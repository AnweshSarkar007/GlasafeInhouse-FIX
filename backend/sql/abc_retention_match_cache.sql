-- Cache Shopify contact matches so the ABC listing RPC does not scan the
-- full Shopify table on every page load.
set statement_timeout = '120s';

create table if not exists public.abc_retention_matches (
  abc_lead_id bigint primary key references public.abc_leads(id) on delete cascade,
  matched_at timestamptz not null default now()
);

alter table public.abc_retention_matches enable row level security;

create or replace function public.refresh_abc_retention_match_for_lead(p_lead_id bigint)
returns void
language plpgsql
set search_path to public, extensions, pg_temp
as $$
declare
  v_lead public.abc_leads%rowtype;
  v_created_at timestamptz;
begin
  select * into v_lead from public.abc_leads where id = p_lead_id;
  if not found then
    return;
  end if;

  v_created_at := coalesce(v_lead.lead_created_at, public.parse_abc_created_at(v_lead.lead_created_at_raw));
  if v_created_at is null then
    return;
  end if;

  if exists (
    select 1
    from public.shopify s
    where s.created_at >= v_created_at
      and s.created_at <= v_created_at + interval '30 hours'
      and (
        (nullif(trim(coalesce(v_lead.email_normalized, '')), '') is not null
         and lower(trim(coalesce(s.email, ''))) = lower(trim(v_lead.email_normalized)))
        or
        (nullif(trim(coalesce(v_lead.phone_normalized, '')), '') is not null
         and (
           right(regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g'), 10) = right(v_lead.phone_normalized, 10)
           or right(regexp_replace(coalesce(s.billing_phone, ''), '[^0-9]', '', 'g'), 10) = right(v_lead.phone_normalized, 10)
           or right(regexp_replace(coalesce(s.shipping_phone, ''), '[^0-9]', '', 'g'), 10) = right(v_lead.phone_normalized, 10)
         ))
      )
  ) then
    insert into public.abc_retention_matches (abc_lead_id)
    values (p_lead_id)
    on conflict (abc_lead_id) do nothing;
  end if;
end;
$$;

create or replace function public.capture_abc_retention_matches_from_lead()
returns trigger
language plpgsql
set search_path to public, extensions, pg_temp
as $$
begin
  perform public.refresh_abc_retention_match_for_lead(new.id);
  return new;
end;
$$;

create or replace function public.capture_abc_retention_matches_from_shopify()
returns trigger
language plpgsql
set search_path to public, extensions, pg_temp
as $$
begin
  if new.created_at is null then
    return new;
  end if;

  insert into public.abc_retention_matches (abc_lead_id)
  select l.id
  from public.abc_leads l
  where coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) is not null
    and coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) <= new.created_at
    and coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) >= new.created_at - interval '30 hours'
    and (
      (nullif(trim(coalesce(l.email_normalized, '')), '') is not null
       and lower(trim(coalesce(new.email, ''))) = lower(trim(l.email_normalized)))
      or
      (nullif(trim(coalesce(l.phone_normalized, '')), '') is not null
       and (
         right(regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g'), 10) = right(l.phone_normalized, 10)
         or right(regexp_replace(coalesce(new.billing_phone, ''), '[^0-9]', '', 'g'), 10) = right(l.phone_normalized, 10)
         or right(regexp_replace(coalesce(new.shipping_phone, ''), '[^0-9]', '', 'g'), 10) = right(l.phone_normalized, 10)
       ))
    )
  on conflict (abc_lead_id) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_abc_retention_match_lead on public.abc_leads;
create trigger trg_abc_retention_match_lead
after insert or update of lead_created_at, lead_created_at_raw, email_normalized, phone_normalized
on public.abc_leads
for each row execute function public.capture_abc_retention_matches_from_lead();

drop trigger if exists trg_abc_retention_match_shopify on public.shopify;
create trigger trg_abc_retention_match_shopify
after insert or update of created_at, email, phone, billing_phone, shipping_phone
on public.shopify
for each row execute function public.capture_abc_retention_matches_from_shopify();

-- One-time backfill for existing leads/orders.
insert into public.abc_retention_matches (abc_lead_id)
select l.id
from public.abc_leads l
where coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) is not null
  and exists (
    select 1
    from public.shopify s
    where s.created_at >= coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw))
      and s.created_at <= coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) + interval '30 hours'
      and (
        (nullif(trim(coalesce(l.email_normalized, '')), '') is not null
         and lower(trim(coalesce(s.email, ''))) = lower(trim(l.email_normalized)))
        or
        (nullif(trim(coalesce(l.phone_normalized, '')), '') is not null
         and (
           right(regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g'), 10) = right(l.phone_normalized, 10)
           or right(regexp_replace(coalesce(s.billing_phone, ''), '[^0-9]', '', 'g'), 10) = right(l.phone_normalized, 10)
           or right(regexp_replace(coalesce(s.shipping_phone, ''), '[^0-9]', '', 'g'), 10) = right(l.phone_normalized, 10)
         ))
      )
  )
on conflict (abc_lead_id) do nothing;

notify pgrst, 'reload schema';
