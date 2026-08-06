create or replace function public.get_cod_team_report_v2(
  p_from_date date,
  p_to_date date,
  p_agent_user_id uuid default null,
  p_agent_mode text default 'ALL'
)
returns jsonb
language sql
stable
security definer
as $$
with params as (
  select
    p_from_date as from_date,
    p_to_date as to_date,
    upper(trim(coalesce(p_agent_mode, 'ALL'))) as agent_mode,
    p_agent_user_id as agent_user_id
),
ist_bounds as (
  select
    (p.from_date::timestamp at time zone 'Asia/Kolkata') as ts_start,
    ((p.to_date + 1)::timestamp at time zone 'Asia/Kolkata') as ts_end_exclusive
  from params p
),
employee_targets as (
  select
    eu.id,
    eu.employee_name,
    eu.cod_report_tags as report_tags
  from public.employee_users eu
  where eu.is_active = true
    and coalesce(cardinality(eu.cod_report_tags), 0) > 0
),
active_targets as (
  select et.*
  from employee_targets et
  cross join params p
  where p.agent_mode = 'ALL'
     or (p.agent_mode = 'AGENT' and et.id = p.agent_user_id)
),
base_orders as (
  select
    f.order_id_clean,
    f.order_id as shopify_order_id,
    f.order_date as shopify_order_date,
    f.payment_method,
    f.shopify_status,
    f.cancelled_at,
    f.current_status,
    f.cod_cancel_reason_offer_not_applied,
    f.cod_cancel_reason_client_asked_to_cancel,
    f.cod_cancel_reason_product_colour_change,
    null::text as tags
  from public.report_order_facts f
  cross join ist_bounds b
  cross join params p
  where f.order_date >= b.ts_start
    and f.order_date < b.ts_end_exclusive
    and upper(trim(coalesce(f.payment_method, ''))) = 'COD'
    and case
      when p.agent_mode = 'ALL' then coalesce(cardinality(f.cod_agent_user_ids), 0) > 0
      when p.agent_mode = 'AGENT' then f.cod_agent_user_ids @> array[p.agent_user_id]
      else false
    end
),
c2p_orders as (
  select
    f.order_id_clean,
    f.order_date as shopify_order_date
  from public.report_order_facts f
  cross join ist_bounds b
  cross join params p
  where f.order_date >= b.ts_start
    and f.order_date < b.ts_end_exclusive
    and coalesce(f.is_c2p, false)
    and coalesce(cardinality(f.cod_agent_user_ids), 0) > 0
    and case
      when p.agent_mode = 'ALL' then true
      when p.agent_mode = 'AGENT' then f.cod_agent_user_ids @> array[p.agent_user_id]
      else false
    end
),
final_data as (
  select
    bo.*,
    case
      when bo.cancelled_at is not null
        and trim(bo.cancelled_at::text) <> ''
        and upper(trim(coalesce(bo.shopify_status, ''))) = 'UNFULFILLED'
      then 'Cancelled'
      when upper(trim(coalesce(bo.current_status, ''))) in (
        'RTO',
        'RTO IN TRANSIT',
        'REACHED BACK AT_SELLER_CITY',
        'REACHED BACK AT SELLER CITY',
        'DESTROYED'
      )
      then 'RTO'
      when upper(trim(coalesce(bo.current_status, ''))) = 'DELIVERED'
      then 'Delivered'
      else 'Not RTO'
    end as final_status
  from base_orders bo
),
summary as (
  select
    count(*)::int as total_cod_confirmed,
    sum(case when final_status = 'RTO' then 1 else 0 end)::int as total_rto,
    sum(case when final_status = 'Cancelled' then 1 else 0 end)::int as total_cancelled,
    sum(case when final_status = 'Cancelled' and cod_cancel_reason_offer_not_applied then 1 else 0 end)::int as cancelled_offer_not_applied,
    sum(case when final_status = 'Cancelled' and cod_cancel_reason_client_asked_to_cancel then 1 else 0 end)::int as cancelled_client_asked_to_cancel,
    sum(case when final_status = 'Cancelled' and cod_cancel_reason_product_colour_change then 1 else 0 end)::int as cancelled_product_colour_change,
    (count(*) - sum(case when final_status = 'Cancelled' then 1 else 0 end))::int as net_orders,
    round(
      sum(case when final_status = 'RTO' then 1 else 0 end)::numeric * 100
      / nullif(
        count(*) - sum(case when final_status = 'Cancelled' then 1 else 0 end),
        0
      ),
      2
    ) as rto_pct
  from final_data
),
daily as (
  select
    (fd.shopify_order_date at time zone 'Asia/Kolkata')::date as day,
    count(*)::int as total_cod_confirmed,
    sum(case when fd.final_status = 'RTO' then 1 else 0 end)::int as total_rto,
    sum(case when fd.final_status = 'Cancelled' then 1 else 0 end)::int as total_cancelled,
    (count(*) - sum(case when fd.final_status = 'Cancelled' then 1 else 0 end))::int as net_orders,
    round(
      sum(case when fd.final_status = 'RTO' then 1 else 0 end)::numeric * 100
      / nullif(
        count(*) - sum(case when fd.final_status = 'Cancelled' then 1 else 0 end),
        0
      ),
      2
    ) as rto_pct
  from final_data fd
  group by (fd.shopify_order_date at time zone 'Asia/Kolkata')::date
),
c2p_summary as (
  select
    count(*)::int as total_c2p
  from c2p_orders
),
c2p_daily as (
  select
    (co.shopify_order_date at time zone 'Asia/Kolkata')::date as day,
    count(*)::int as total_c2p
  from c2p_orders co
  group by (co.shopify_order_date at time zone 'Asia/Kolkata')::date
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'totalCodConfirmed', coalesce((select total_cod_confirmed from summary), 0),
    'rto', coalesce((select total_rto from summary), 0),
    'cancelled', coalesce((select total_cancelled from summary), 0),
    'cancelledOfferNotApplied', coalesce((select cancelled_offer_not_applied from summary), 0),
    'cancelledClientAskedToCancel', coalesce((select cancelled_client_asked_to_cancel from summary), 0),
    'cancelledProductColourChange', coalesce((select cancelled_product_colour_change from summary), 0),
    'netDelivered', coalesce((select net_orders from summary), 0),
    'rtoPct', coalesce((select rto_pct from summary), 0),
    'c2p', coalesce((select total_c2p from c2p_summary), 0),
    'agentMode', (select agent_mode from params),
    'agentUserId', (select agent_user_id from params)
  ),
  'dailyTrend', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'totalCodConfirmed', coalesce(d.total_cod_confirmed, 0),
        'rto', coalesce(d.total_rto, 0),
        'cancelled', coalesce(d.total_cancelled, 0),
        'netDelivered', coalesce(d.net_orders, 0),
        'rtoPct', coalesce(d.rto_pct, 0),
        'c2p', coalesce(cd.total_c2p, 0)
      )
      order by d.day
    )
    from (
      select gs::date as day
      from generate_series((select from_date from params), (select to_date from params), interval '1 day') gs
    ) days
    left join daily d on d.day = days.day
    left join c2p_daily cd on cd.day = days.day
  ), '[]'::jsonb),
  'selectedAgent', (
    select case
      when (select agent_mode from params) = 'AGENT' and t.id is not null
        then jsonb_build_object(
          'id', t.id,
          'name', t.employee_name,
          'tag', array_to_string(t.report_tags, ', '),
          'tags', t.report_tags
        )
      else jsonb_build_object(
        'id', null,
        'name', 'All COD Agents',
        'tag', null,
        'tags', null
      )
    end
    from params p
    left join lateral (
      select t.id, t.employee_name, t.report_tags
      from active_targets t
      order by t.employee_name
      limit 1
    ) t on true
  )
)
from params p;
$$;
