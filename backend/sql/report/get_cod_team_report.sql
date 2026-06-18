create or replace function public.get_cod_team_report(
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
employee_tags as (
  select
    eu.id,
    eu.employee_name,
    public.agent_tag_from_name('COD_', eu.employee_name) as base_tag
  from public.employee_users eu
  where eu.is_active = true
    and nullif(trim(coalesce(eu.employee_name, '')), '') is not null
),
active_targets as (
  select et.*
  from employee_tags et
  cross join params p
  where p.agent_mode = 'ALL'
     or (p.agent_mode = 'AGENT' and et.id = p.agent_user_id)
),
shopify_agg as (
  select distinct on (replace(s.name, '#', ''))
    replace(s.name, '#', '') as order_id_clean,
    s.tags
  from public.shopify s
  where nullif(trim(coalesce(s.name, '')), '') is not null
  order by
    replace(s.name, '#', ''),
    s.updated_at desc nulls last,
    s.created_at desc nulls last,
    s.auto_id desc
),
base_orders as (
  select
    mo.order_id_clean,
    mo.order_id as shopify_order_id,
    mo.order_date,
    mo.payment_method,
    mo.shopify_status,
    mo.cancelled_at,
    mo.current_status,
    sa.tags,
    case
      when mo.cancelled_at is not null
        and trim(coalesce(mo.cancelled_at::text, '')) <> ''
        and upper(trim(coalesce(mo.shopify_status, ''))) = 'UNFULFILLED'
      then 'Cancelled'
      when upper(trim(coalesce(mo.current_status, ''))) in (
        'RTO',
        'RTO IN TRANSIT',
        'REACHED BACK AT_SELLER_CITY',
        'REACHED BACK AT SELLER CITY',
        'DESTROYED'
      )
      then 'RTO'
      when upper(trim(coalesce(mo.current_status, ''))) = 'DELIVERED'
      then 'Delivered'
      else 'Not RTO'
    end as final_status
  from public.master_orders mo
  left join shopify_agg sa
    on sa.order_id_clean = mo.order_id_clean
  cross join params p
  where mo.order_date::timestamptz::date between p.from_date and p.to_date
    and upper(trim(coalesce(mo.payment_method, ''))) = 'COD'
    and exists (
      select 1
      from active_targets t
      where sa.tags ilike '%' || t.base_tag || '%'
    )
),
summary as (
  select
    count(*)::int as total_cod_confirmed,
    count(*) filter (where final_status = 'RTO')::int as total_rto,
    count(*) filter (where final_status = 'Cancelled')::int as total_cancelled,
    count(*) filter (where final_status = 'Delivered')::int as total_delivered,
    count(*) filter (
      where exists (
        select 1
        from active_targets t
        where coalesce(tags, '') ilike '%' || t.base_tag || '_C2P%'
      )
    )::int as total_c2p
  from base_orders
),
daily as (
  select
    mo.order_date::timestamptz::date as day,
    count(*)::int as total_cod_confirmed,
    count(*) filter (where mo.final_status = 'RTO')::int as total_rto,
    count(*) filter (where mo.final_status = 'Cancelled')::int as total_cancelled,
    count(*) filter (where mo.final_status = 'Delivered')::int as total_delivered,
    count(*) filter (
      where exists (
        select 1
        from active_targets t
        where coalesce(mo.tags, '') ilike '%' || t.base_tag || '_C2P%'
      )
    )::int as total_c2p
  from base_orders mo
  group by mo.order_date::timestamptz::date
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'totalCodConfirmed', coalesce((select total_cod_confirmed from summary), 0),
    'rto', coalesce((select total_rto from summary), 0),
    'cancelled', coalesce((select total_cancelled from summary), 0),
    'netDelivered',
      coalesce((select total_cod_confirmed from summary), 0)
      - coalesce((select total_rto from summary), 0)
      - coalesce((select total_cancelled from summary), 0),
    'rtoPct',
      case
        when coalesce((select total_cod_confirmed from summary), 0) - coalesce((select total_cancelled from summary), 0) = 0 then 0
        else round(
          coalesce((select total_rto from summary), 0)::numeric * 100
          /
          nullif(
            coalesce((select total_cod_confirmed from summary), 0) - coalesce((select total_cancelled from summary), 0),
            0
          ),
          2
        )
      end,
    'c2p', coalesce((select total_c2p from summary), 0),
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
        'netDelivered',
          coalesce(d.total_cod_confirmed, 0)
          - coalesce(d.total_rto, 0)
          - coalesce(d.total_cancelled, 0),
        'c2p', coalesce(d.total_c2p, 0)
      )
      order by d.day
    )
    from (
      select gs::date as day
      from generate_series((select from_date from params), (select to_date from params), interval '1 day') gs
    ) days
    left join daily d on d.day = days.day
  ), '[]'::jsonb),
  'selectedAgent', (
    select case
      when (select agent_mode from params) = 'AGENT' and t.id is not null
        then jsonb_build_object(
          'id', t.id,
          'name', t.employee_name,
          'tag', t.base_tag
        )
      else jsonb_build_object(
        'id', null,
        'name', 'All COD Agents',
        'tag', null
      )
    end
    from params p
    left join lateral (
      select t.id, t.employee_name, t.base_tag
      from active_targets t
      limit 1
    ) t on true
  )
);
$$;
