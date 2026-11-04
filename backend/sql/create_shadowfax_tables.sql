-- Shadowfax daily delta report storage and durable unmapped-status observations.
-- Apply manually to Supabase before enabling the Shadowfax upload in production.

create table if not exists public.shadowfax (
  awb text primary key,
  client_order_id text not null,
  client text,
  request_type text,
  customer_pincode text,
  customer_city text,
  customer_contact_number text,
  order_date timestamptz,
  last_status_updated_at timestamptz,
  first_attempt_at timestamptz,
  cancelled_date timestamptz,
  delivery_date timestamptz,
  rto_date timestamptz,
  no_of_attempts integer not null default 0,
  category text,
  subcategory text,
  order_status text,
  payment_mode text,
  cod_amount numeric(14,2),
  status text,
  picked_timestamp timestamptz,
  estimated_delivery_date timestamptz,
  current_location text,
  rto_reason text,
  final_status text,
  status_is_mapped boolean not null default false,
  source_file text,
  synced_at timestamptz not null default now()
);

create index if not exists shadowfax_client_order_id_status_idx
  on public.shadowfax (client_order_id, last_status_updated_at desc nulls last);

create index if not exists shadowfax_synced_at_idx
  on public.shadowfax (synced_at desc);

alter table public.shadowfax enable row level security;
revoke all on table public.shadowfax from anon, authenticated;
grant select, insert, update on table public.shadowfax to service_role;

create table if not exists public.shadowfax_status_observations (
  status_key text primary key,
  raw_status text,
  raw_order_status text,
  raw_subcategory text,
  raw_category text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  observation_count bigint not null default 0,
  sample_client_order_id text,
  sample_awb text
);

create index if not exists shadowfax_status_observations_last_seen_idx
  on public.shadowfax_status_observations (last_seen_at desc);

alter table public.shadowfax_status_observations enable row level security;
revoke all on table public.shadowfax_status_observations from anon, authenticated;
grant select, insert, update on table public.shadowfax_status_observations to service_role;

create or replace function public.record_shadowfax_status_observations(p_observations jsonb)
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, public
as $function$
declare
  v_observation record;
  v_count integer := 0;
begin
  for v_observation in
    select *
    from jsonb_to_recordset(coalesce(p_observations, '[]'::jsonb)) as x(
      status_key text,
      raw_status text,
      raw_order_status text,
      raw_subcategory text,
      raw_category text,
      observed_count bigint,
      sample_client_order_id text,
      sample_awb text
    )
  loop
    insert into public.shadowfax_status_observations (
      status_key,
      raw_status,
      raw_order_status,
      raw_subcategory,
      raw_category,
      observation_count,
      sample_client_order_id,
      sample_awb
    ) values (
      v_observation.status_key,
      v_observation.raw_status,
      v_observation.raw_order_status,
      v_observation.raw_subcategory,
      v_observation.raw_category,
      greatest(coalesce(v_observation.observed_count, 1), 1),
      v_observation.sample_client_order_id,
      v_observation.sample_awb
    )
    on conflict (status_key) do update set
      raw_status = excluded.raw_status,
      raw_order_status = excluded.raw_order_status,
      raw_subcategory = excluded.raw_subcategory,
      raw_category = excluded.raw_category,
      last_seen_at = now(),
      observation_count = public.shadowfax_status_observations.observation_count + excluded.observation_count,
      sample_client_order_id = excluded.sample_client_order_id,
      sample_awb = excluded.sample_awb;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

revoke all on function public.record_shadowfax_status_observations(jsonb) from public, anon, authenticated;
grant execute on function public.record_shadowfax_status_observations(jsonb) to service_role;
