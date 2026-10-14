create or replace function public.assign_abc_workspace_tickets(
  p_lead_ids bigint[],
  p_user_id uuid,
  p_agent_name text
)
returns setof public.abc_leads
language plpgsql
as $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.abc_leads l
  where l.id = any(p_lead_ids)
    and l.assigned_to_user_id is null
    and coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) < now() - interval '30 hours'
    and not exists (
      select 1 from public.shopify s
      where s.created_at >= coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw))
        and s.created_at <= coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) + interval '30 hours'
        and ((nullif(trim(coalesce(l.email_normalized, '')), '') is not null and lower(trim(coalesce(s.email, ''))) = lower(trim(l.email_normalized)))
          or (nullif(trim(coalesce(l.phone_normalized, '')), '') is not null and exists (
            select 1 from unnest(array[s.phone, s.billing_phone, s.shipping_phone]) ph(value)
            where right(regexp_replace(coalesce(ph.value, ''), '[^0-9]', '', 'g'), 10) = right(l.phone_normalized, 10)
          )))
    );
  if v_count <> coalesce(cardinality(p_lead_ids), 0) then
    raise exception 'One or more ABC leads are unavailable or outside the eligible retention window.';
  end if;

  return query
  update public.abc_leads
  set assigned_to_user_id = p_user_id, assigned_to_name = p_agent_name,
      assigned_view = 'ABC', assigned_at = now(), updated_at = now()
  where id = any(p_lead_ids) and assigned_to_user_id is null
  returning *;
end;
$$;

notify pgrst, 'reload schema';
