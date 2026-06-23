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
    eu.cod_report_tags
  from public.employee_users eu
  where eu.is_active = true
    and coalesce(cardinality(eu.cod_report_tags), 0) > 0
),
active_targets as (
  select et.*
  from employee_tags et
  cross join params p
  where p.agent_mode = 'ALL'
     or (p.agent_mode = 'AGENT' and et.id = p.agent_user_id)
),
base_orders as (
  select f.*
  from public.report_order_facts f
  cross join params p
  where f.order_date_ist between p.from_date and p.to_date
    and (
      upper(trim(coalesce(f.payment_method, ''))) = 'COD'
      or f.is_c2p
    )
    and (
      p.agent_mode = 'ALL'
      or (p.agent_mode = 'AGENT' and p.agent_user_id is not null and f.cod_agent_user_ids @> array[p.agent_user_id]::uuid[])
    )
),
summary as (
  select
    count(*)::int as total_cod_confirmed,
    count(*) filter (where current_is_rto)::int as total_rto,
    count(*) filter (where current_is_cancelled and not current_is_rto and not is_c2p)::int as total_cancelled,
    count(*) filter (
      where current_is_cancelled
        and not current_is_rto
        and not is_c2p
        and cod_cancel_reason_offer_not_applied
    )::int as total_cancelled_offer_not_applied,
    count(*) filter (
      where current_is_cancelled
        and not current_is_rto
        and not is_c2p
        and cod_cancel_reason_client_asked_to_cancel
    )::int as total_cancelled_client_asked_to_cancel,
    count(*) filter (
      where current_is_cancelled
        and not current_is_rto
        and not is_c2p
        and cod_cancel_reason_product_colour_change
    )::int as total_cancelled_product_colour_change,
    count(*) filter (where current_is_delivered)::int as total_delivered,
    count(*) filter (where is_c2p)::int as total_c2p
  from base_orders
),
daily as (
  select
    bo.order_date_ist as day,
    count(*)::int as total_cod_confirmed,
    count(*) filter (where bo.current_is_rto)::int as total_rto,
    count(*) filter (where bo.current_is_cancelled and not bo.current_is_rto and not bo.is_c2p)::int as total_cancelled,
    count(*) filter (
      where bo.current_is_cancelled
        and not bo.current_is_rto
        and not bo.is_c2p
        and bo.cod_cancel_reason_offer_not_applied
    )::int as total_cancelled_offer_not_applied,
    count(*) filter (
      where bo.current_is_cancelled
        and not bo.current_is_rto
        and not bo.is_c2p
        and bo.cod_cancel_reason_client_asked_to_cancel
    )::int as total_cancelled_client_asked_to_cancel,
    count(*) filter (
      where bo.current_is_cancelled
        and not bo.current_is_rto
        and not bo.is_c2p
        and bo.cod_cancel_reason_product_colour_change
    )::int as total_cancelled_product_colour_change,
    count(*) filter (where bo.current_is_delivered)::int as total_delivered,
    count(*) filter (where bo.is_c2p)::int as total_c2p
  from base_orders bo
  group by bo.order_date_ist
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'totalCodConfirmed', coalesce((select total_cod_confirmed from summary), 0),
    'rto', coalesce((select total_rto from summary), 0),
    'cancelled', coalesce((select total_cancelled from summary), 0),
    'cancelledOfferNotApplied', coalesce((select total_cancelled_offer_not_applied from summary), 0),
    'cancelledClientAskedToCancel', coalesce((select total_cancelled_client_asked_to_cancel from summary), 0),
    'cancelledProductColourChange', coalesce((select total_cancelled_product_colour_change from summary), 0),
    'netDelivered',
      coalesce((select total_cod_confirmed from summary), 0)
      - coalesce((select total_rto from summary), 0)
      - coalesce((select total_cancelled from summary), 0)
      - coalesce((select total_c2p from summary), 0),
    'rtoPct',
      case
        when coalesce((select total_cod_confirmed from summary), 0) = 0 then 0
        else round(
          coalesce((select total_rto from summary), 0)::numeric * 100
          / nullif(coalesce((select total_cod_confirmed from summary), 0), 0),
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
        'cancelledOfferNotApplied', coalesce(d.total_cancelled_offer_not_applied, 0),
        'cancelledClientAskedToCancel', coalesce(d.total_cancelled_client_asked_to_cancel, 0),
        'cancelledProductColourChange', coalesce(d.total_cancelled_product_colour_change, 0),
        'netDelivered',
          coalesce(d.total_cod_confirmed, 0)
          - coalesce(d.total_rto, 0)
          - coalesce(d.total_cancelled, 0)
          - coalesce(d.total_c2p, 0),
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
          'tag', array_to_string(t.cod_report_tags, ', '),
          'tags', t.cod_report_tags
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
      select t.id, t.employee_name, t.cod_report_tags
      from active_targets t
      limit 1
    ) t on true
  )
)
from params p;
$$;
