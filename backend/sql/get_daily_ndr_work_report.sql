-- Daily NDR Work Report (one row per order per selected India date).
--
-- Reporting date = the date the work was SAVED (order_logs.created_at in
-- Asia/Kolkata), NOT the order/pickup/journey date. Status & AWB come from the
-- action-time snapshots so an order worked as "NDR 2" still exports as "NDR 2"
-- even after it later becomes Delivered/RTO.
--
-- Run AFTER sql/add_order_log_report_snapshots.sql.

create or replace function public.get_daily_ndr_work_report(
  p_report_date date,
  p_agent_user_id uuid default null,
  p_agent_mode text default 'ALL'
)
returns table (
  report_date date,
  order_id text,
  awb text,
  current_status text,
  remarks text,
  notes text
)
language sql
stable
security definer
as $$
  with bounds as (
    select
      ((p_report_date::timestamp at time zone 'Asia/Kolkata') at time zone 'UTC') as start_at_utc,
      (((p_report_date + 1)::timestamp at time zone 'Asia/Kolkata') at time zone 'UTC') as end_at_utc
  ),
  base as (
    select
      ol.id,
      ol.order_id_clean,
      ol.field_name,
      ol.new_value,
      ol.agent_name,
      ol.agent_user_id,
      ol.created_at,
      ol.status_at_action,
      ol.awb_at_action,
      ol.queue_type,
      ol.action_section,
      coalesce(ol.queue_type,
        case when ol.action_section in ('NDR','OFD','RTO','SEARCH') then ol.action_section end) as q
    from public.order_logs ol
    cross join bounds b
    where ol.created_at >= b.start_at_utc
      and ol.created_at < b.end_at_utc
      and (
        ol.queue_type = 'NDR'
        or ol.action_section = 'NDR'
        or (ol.queue_type is null and upper(coalesce(ol.status_at_action, '')) like 'NDR%')
      )
  ),
  ndr as (
    select
      id,
      order_id_clean,
      field_name,
      new_value,
      agent_name,
      agent_user_id,
      created_at,
      status_at_action,
      awb_at_action
    from base
    where (q = 'NDR' or (q is null and upper(coalesce(status_at_action, '')) like 'NDR%'))
      and (
        p_agent_mode = 'ALL'
        or (p_agent_mode = 'UNASSIGNED' and agent_user_id is null and agent_name is null)
        or (p_agent_mode = 'AGENT' and agent_user_id = p_agent_user_id)
      )
  ),
  remark_vals as (
    select order_id_clean, trim(new_value) as val, min(created_at) as first_seen
    from ndr
    where field_name ~* '(^|_)remarks$' and length(trim(coalesce(new_value, ''))) > 0
    group by order_id_clean, trim(new_value)
  ),
  remarks as (
    select order_id_clean, string_agg(val, ' | ' order by first_seen) as remarks
    from remark_vals group by order_id_clean
  ),
  note_vals as (
    select order_id_clean, trim(new_value) as val, min(created_at) as first_seen
    from ndr
    where field_name ~* '(^|_)notes$' and length(trim(coalesce(new_value, ''))) > 0
    group by order_id_clean, trim(new_value)
  ),
  notes as (
    select order_id_clean, string_agg(val, ' | ' order by first_seen) as notes
    from note_vals group by order_id_clean
  ),
  latest as (
    select distinct on (order_id_clean)
      order_id_clean, awb_at_action, status_at_action
    from ndr
    order by order_id_clean, created_at desc, id desc
  ),
  orders as (
    select distinct order_id_clean from ndr
  )
  select
    p_report_date as report_date,
    coalesce(mo.order_id, '#' || o.order_id_clean) as order_id,
    coalesce(l.awb_at_action, mo.awb, '') as awb,
    coalesce(l.status_at_action, 'NDR') as current_status,
    coalesce(r.remarks, '') as remarks,
    coalesce(n.notes, '') as notes
  from orders o
  left join latest l on l.order_id_clean = o.order_id_clean
  left join remarks r on r.order_id_clean = o.order_id_clean
  left join notes n on n.order_id_clean = o.order_id_clean
  left join public.master_orders mo on mo.order_id_clean = o.order_id_clean
  order by coalesce(mo.order_id, o.order_id_clean);
$$;

notify pgrst, 'reload schema';
