create or replace function public.get_team_performance_dashboard_v2(
  p_start_date date,
  p_end_date date
)
returns jsonb
language sql
stable
security definer
as $$
with
ist_bounds as (
  select
    (p_start_date::timestamp at time zone 'Asia/Kolkata') as ts_start,
    ((p_end_date + 1)::timestamp at time zone 'Asia/Kolkata') as ts_end_exclusive
),
active_emps as (
  select
    eu.id,
    eu.employee_name,
    public.normalize_agent_name(eu.employee_name) as name_key
  from public.employee_users eu
  where eu.is_active = true
    and nullif(trim(coalesce(eu.employee_name, '')), '') is not null
),
oz_calls as (
  select
    public.normalize_agent_name(s.agent_name) as name_key,
    sum(case when lower(trim(s.call_type)) = 'inbound' then coalesce(s.total_calls, 0) else 0 end)::int as inbound_total,
    sum(case when lower(trim(s.call_type)) = 'inbound' then coalesce(s.answered_calls, 0) else 0 end)::int as inbound_answered,
    sum(case when lower(trim(s.call_type)) = 'inbound' then coalesce(s.abandoned_calls, 0) else 0 end)::int as inbound_abandoned,
    sum(case when lower(trim(s.call_type)) = 'manual' then coalesce(s.total_calls, 0) else 0 end)::int as outbound_total,
    sum(case when lower(trim(s.call_type)) = 'manual' then coalesce(s.answered_calls, 0) else 0 end)::int as outbound_answered,
    sum(case when lower(trim(s.call_type)) = 'manual' then coalesce(s.abandoned_calls, 0) else 0 end)::int as outbound_not_answered,
    sum(public.parse_talk_time_seconds(s.total_talk_time))::int as talk_time_seconds
  from public.ozontel_agent_call_summary s
  where s.report_date between p_start_date and p_end_date
    and s.report_date is not null
    and nullif(trim(coalesce(s.agent_name, '')), '') is not null
  group by 1
),
productive_events as (
  select
    public.normalize_agent_name(ld.agent) as name_key,
    extract(epoch from (ld.end_date - ld.start_date))::int as productive_seconds,
    case
      when date(ld.start_date at time zone 'Asia/Kolkata') <> date(ld.end_date at time zone 'Asia/Kolkata') then 1
      else 0
    end as is_midnight_crossing
  from public.ozontel_agent_login_details ld
  cross join ist_bounds b
  where ld.start_date >= b.ts_start
    and ld.start_date < b.ts_end_exclusive
    and ld.end_date is not null
    and ld.end_date > ld.start_date
    and (
      lower(trim(ld.event)) in ('idle', 'calling', 'busy', 'acw', 'aux', 'meetingreview')
      or (
        lower(trim(ld.event)) = 'pause'
        and lower(trim(coalesce(ld."break", ''))) = 'meetingreview'
      )
    )
    and nullif(trim(coalesce(ld.agent, '')), '') is not null
),
oz_prod as (
  select
    name_key,
    sum(greatest(0, productive_seconds))::int as productive_seconds,
    sum(is_midnight_crossing)::int as midnight_sessions
  from productive_events
  group by 1
),
kwik as (
  select
    public.normalize_agent_name(a.agent_name) as name_key,
    count(distinct a.assignment_key) filter (
      where a.first_assigned_at >= (select ts_start from ist_bounds)
        and a.first_assigned_at < (select ts_end_exclusive from ist_bounds)
    )::int as kwik_assigned,
    count(distinct a.assignment_key) filter (
      where coalesce(a.resolved, false)
        and a.first_assigned_at >= (select ts_start from ist_bounds)
        and a.first_assigned_at < (select ts_end_exclusive from ist_bounds)
    )::int as kwik_resolved,
    round(avg(
      coalesce(
        extract(epoch from (a.first_agent_message_time - a.first_assigned_at)),
        a.frt_seconds
      )
    ) filter (
      where a.first_agent_message_time is not null
        and lower(trim(coalesce(a.channel, ''))) = 'whatsapp'
        and a.first_assigned_at >= (select ts_start from ist_bounds)
        and a.first_assigned_at < (select ts_end_exclusive from ist_bounds)
    ))::int as avg_frt_seconds,
    count(distinct a.ticket_id) filter (
      where k.rating is not null
        and coalesce(k.ticket_updated_at, k.ticket_created_at) >= (select ts_start from ist_bounds)
        and coalesce(k.ticket_updated_at, k.ticket_created_at) < (select ts_end_exclusive from ist_bounds)
    )::int as rated_ticket_count,
    round(avg(k.rating) filter (
      where k.rating is not null
        and coalesce(k.ticket_updated_at, k.ticket_created_at) >= (select ts_start from ist_bounds)
        and coalesce(k.ticket_updated_at, k.ticket_created_at) < (select ts_end_exclusive from ist_bounds)
    ), 2) as average_rating,
    round(
      100.0 * count(distinct a.ticket_id) filter (
        where k.rating >= 4
          and coalesce(k.ticket_updated_at, k.ticket_created_at) >= (select ts_start from ist_bounds)
          and coalesce(k.ticket_updated_at, k.ticket_created_at) < (select ts_end_exclusive from ist_bounds)
      )::numeric
      / nullif(count(distinct a.ticket_id) filter (
        where k.rating is not null
          and coalesce(k.ticket_updated_at, k.ticket_created_at) >= (select ts_start from ist_bounds)
          and coalesce(k.ticket_updated_at, k.ticket_created_at) < (select ts_end_exclusive from ist_bounds)
      ), 0)
    , 2) as csat_percentage
  from public.kwikengage_agent_assignments a
  left join public.kwikengage k
    on k.ticket_id = a.ticket_id
   and public.normalize_agent_name(k.agent_name) = public.normalize_agent_name(a.agent_name)
  where nullif(trim(coalesce(a.agent_name, '')), '') is not null
  group by 1
),
cod_scope_orders as (
  select
    u.agent_user_id,
    f.order_id_clean,
    f.order_id,
    f.order_date,
    f.payment_method,
    f.shopify_status,
    f.cancelled_at,
    f.current_status,
    coalesce(f.is_c2p, false) as is_c2p,
    coalesce(f.journey_rto_recovery, false) as journey_rto_recovery
  from public.report_order_facts f
  cross join lateral unnest(coalesce(f.cod_agent_user_ids, '{}'::uuid[])) as u(agent_user_id)
  where f.order_date >= (select ts_start from ist_bounds)
    and f.order_date < (select ts_end_exclusive from ist_bounds)
    and (
      upper(trim(coalesce(f.payment_method, ''))) = 'COD'
      or upper(trim(coalesce(f.payment_group, ''))) = 'COD'
      or coalesce(f.is_c2p, false)
    )
),
cod_base_orders as (
  select
    sco.agent_user_id,
    sco.order_id_clean,
    sco.order_id,
    sco.order_date,
    sco.payment_method,
    sco.shopify_status,
    sco.cancelled_at,
    sco.current_status
  from cod_scope_orders sco
  where upper(trim(coalesce(sco.payment_method, ''))) = 'COD'
),
cod_c2p_orders as (
  select
    sco.agent_user_id,
    sco.order_id_clean,
    sco.order_date
  from cod_scope_orders sco
  where sco.is_c2p
),
cod_final_data as (
  select
    cbo.agent_user_id,
    cbo.order_id_clean,
    cbo.order_id,
    cbo.order_date,
    case
      when cbo.cancelled_at is not null
        and trim(cbo.cancelled_at::text) <> ''
        and upper(trim(coalesce(cbo.shopify_status, ''))) = 'UNFULFILLED'
      then 'Cancelled'
      when upper(trim(coalesce(cbo.current_status, ''))) in (
        'RTO',
        'RTO IN TRANSIT',
        'REACHED BACK AT_SELLER_CITY',
        'REACHED BACK AT SELLER CITY',
        'DESTROYED'
      )
      then 'RTO'
      when upper(trim(coalesce(cbo.current_status, ''))) = 'DELIVERED'
      then 'Delivered'
      else 'Not RTO'
    end as final_status
  from cod_base_orders cbo
),
cod_recovery_facts as (
  select
    f.agent_user_id,
    count(*) filter (where f.journey_rto_recovery)::int as cod_recovered
  from cod_scope_orders f
  group by f.agent_user_id
),
cod_c2p_facts as (
  select
    cco.agent_user_id,
    count(*)::int as cod_c2p
  from cod_c2p_orders cco
  group by 1
),
cod_facts as (
  select
    cbm.agent_user_id,
    cbm.cod_confirmed,
    coalesce(ccf.cod_c2p, 0) as cod_c2p,
    cbm.cod_cancelled,
    cbm.cod_rto,
    coalesce(crf.cod_recovered, 0) as cod_recovered,
    cbm.cod_net,
    cbm.cod_rto_pct
  from (
    select
      cfd.agent_user_id,
      count(*)::int as cod_confirmed,
      count(*) filter (where cfd.final_status = 'Cancelled')::int as cod_cancelled,
      count(*) filter (where cfd.final_status = 'RTO')::int as cod_rto,
      (
        count(*)
        - count(*) filter (where cfd.final_status = 'Cancelled')
      )::int as cod_net,
      round(
        100.0 * count(*) filter (where cfd.final_status = 'RTO')::numeric
        / nullif(
          count(*) - count(*) filter (where cfd.final_status = 'Cancelled'),
          0
        ),
        2
      ) as cod_rto_pct
    from cod_final_data cfd
    group by 1
  ) cbm
  left join cod_recovery_facts crf
    on crf.agent_user_id = cbm.agent_user_id
  left join cod_c2p_facts ccf
    on ccf.agent_user_id = cbm.agent_user_id
),
abc_base_orders as (
  select
    u.agent_user_id,
    f.order_id_clean,
    f.order_id,
    f.order_date,
    f.order_total::numeric(12,2) as order_total,
    f.cancelled_at,
    f.current_status,
    f.shopify_status,
    f.payment_method
  from public.report_order_facts f
  cross join lateral unnest(coalesce(f.abc_agent_user_ids, '{}'::uuid[])) as u(agent_user_id)
  where f.order_date >= (select ts_start from ist_bounds)
    and f.order_date < (select ts_end_exclusive from ist_bounds)
),
abc_marked_orders as (
  select
    abo.agent_user_id,
    abo.order_id_clean,
    abo.order_id,
    abo.order_date,
    abo.order_total,
    abo.payment_method,
    case
      when abo.cancelled_at is not null
        and trim(abo.cancelled_at::text) <> ''
        and upper(trim(coalesce(abo.shopify_status, ''))) = 'UNFULFILLED'
      then 'Cancelled'
      when upper(trim(coalesce(abo.current_status, ''))) in (
        'RTO',
        'RTO IN TRANSIT',
        'REACHED BACK AT_SELLER_CITY',
        'REACHED BACK AT SELLER CITY',
        'DESTROYED'
      )
      then 'RTO'
      else 'Delivered'
    end as order_status
  from abc_base_orders abo
),
abc_facts as (
  select
    amo.agent_user_id,
    count(*)::int as abc_total_orders,
    count(*) filter (
      where upper(trim(coalesce(amo.payment_method, ''))) = 'COD'
    )::int as abc_cod_orders,
    count(*) filter (
      where upper(trim(coalesce(amo.payment_method, ''))) <> 'COD'
    )::int as abc_prepaid_orders,
    coalesce(sum(amo.order_total), 0)::numeric(12,2) as abc_total_order_value
  from abc_marked_orders amo
  group by 1
),
ops_facts as (
  select
    ae.id as agent_user_id,
    count(*) filter (where not f.current_is_cancelled)::int as ops_net_orders,
    count(*) filter (
      where not f.current_is_cancelled
        and f.punched_at is not null
    )::int as ops_punched_orders,
    count(*) filter (
      where not f.current_is_cancelled
        and f.punched_at is not null
        and f.pickup_date_gap_days is not null
        and f.pickup_date_gap_days <= 1
    )::int as ops_orders_picked_up,
    round(
      count(*) filter (
        where not f.current_is_cancelled
          and f.punched_at is not null
          and f.punched_isodow <> 7
          and f.pickup_date_gap_days is not null
          and f.pickup_date_gap_days <= 1
      )::numeric * 100
      / nullif(count(*) filter (
        where not f.current_is_cancelled
          and f.punched_at is not null
          and f.punched_isodow <> 7
      ), 0),
      2
    ) as ops_pickup_24h_pct,
    round(
      count(*) filter (
        where not f.current_is_cancelled
          and f.punched_at is not null
          and f.punched_isodow <> 7
          and f.pickup_date_gap_days is not null
          and f.pickup_date_gap_days <= 2
      )::numeric * 100
      / nullif(count(*) filter (
        where not f.current_is_cancelled
          and f.punched_at is not null
          and f.punched_isodow <> 7
      ), 0),
      2
    ) as ops_pickup_48h_pct
  from public.report_order_facts f
  join active_emps ae
    on f.punched_by_user_id = ae.id
    or (
      f.punched_by_user_id is null
      and public.normalize_agent_name(f.punched_by_name) = ae.name_key
    )
  where f.order_date >= (select ts_start from ist_bounds)
    and f.order_date < (select ts_end_exclusive from ist_bounds)
  group by ae.id
),
ofd_team_summary as (
  select
    count(*)::int as ofd_orders,
    count(*) filter (where f.journey_delivered)::int as ofd_to_delivered_orders,
    count(*) filter (
      where not f.journey_delivered
        and not f.journey_rto
        and (
          f.journey_ndr1
          or f.journey_ndr2
          or f.journey_ndr3
          or f.journey_ndr4
          or f.journey_ofd_to_ndr
        )
    )::int as ofd_to_ndr_orders,
    count(*) filter (where f.journey_rto and not f.journey_delivered)::int as ofd_to_rto_orders,
    count(*) filter (
      where f.journey_ndr1
         or f.journey_ndr2
         or f.journey_ndr3
         or f.journey_ndr4
         or f.journey_ofd_to_ndr
    )::int as ndr_base_orders,
    count(*) filter (
      where not f.journey_delivered
        and not f.journey_rto
        and not (
          f.journey_ndr1
          or f.journey_ndr2
          or f.journey_ndr3
          or f.journey_ndr4
          or f.journey_ofd_to_ndr
        )
    )::int as ofd_pending_orders,
    count(*) filter (
      where (f.journey_ndr1 or f.journey_ndr2 or f.journey_ndr3 or f.journey_ndr4 or f.journey_ofd_to_ndr)
        and f.journey_delivered
    )::int as ndr_to_delivered_orders,
    count(*) filter (
      where (f.journey_ndr1 or f.journey_ndr2 or f.journey_ndr3 or f.journey_ndr4 or f.journey_ofd_to_ndr)
        and f.journey_rto
    )::int as ndr_to_rto_orders,
    round(
      100.0 * count(*) filter (where f.journey_delivered)::numeric
      / nullif(count(*), 0),
      2
    ) as ofd_to_delivered_pct,
    round(
      100.0 * count(*) filter (
        where not f.journey_delivered
          and not f.journey_rto
          and (
            f.journey_ndr1
            or f.journey_ndr2
            or f.journey_ndr3
            or f.journey_ndr4
            or f.journey_ofd_to_ndr
          )
      )::numeric
      / nullif(count(*), 0),
      2
    ) as ofd_to_ndr_pct,
    round(
      100.0 * count(*) filter (where f.journey_rto and not f.journey_delivered)::numeric
      / nullif(count(*), 0),
      2
    ) as ofd_to_rto_pct,
    round(
      100.0 * count(*) filter (
        where not f.journey_delivered
          and not f.journey_rto
          and not (
            f.journey_ndr1
            or f.journey_ndr2
            or f.journey_ndr3
            or f.journey_ndr4
            or f.journey_ofd_to_ndr
          )
      )::numeric
      / nullif(count(*), 0),
      2
    ) as ofd_pending_pct,
    round(
      100.0 * count(*) filter (
        where (f.journey_ndr1 or f.journey_ndr2 or f.journey_ndr3 or f.journey_ndr4 or f.journey_ofd_to_ndr)
          and f.journey_delivered
      )::numeric
      / nullif(count(*) filter (
        where f.journey_ndr1
           or f.journey_ndr2
           or f.journey_ndr3
           or f.journey_ndr4
           or f.journey_ofd_to_ndr
      ), 0),
      2
    ) as ndr_to_delivered_pct,
    round(
      100.0 * count(*) filter (
        where (f.journey_ndr1 or f.journey_ndr2 or f.journey_ndr3 or f.journey_ndr4 or f.journey_ofd_to_ndr)
          and f.journey_rto
      )::numeric
      / nullif(count(*) filter (
        where f.journey_ndr1
           or f.journey_ndr2
           or f.journey_ndr3
           or f.journey_ndr4
           or f.journey_ofd_to_ndr
      ), 0),
      2
    ) as ndr_to_rto_pct
  from public.report_order_facts f
  where f.ofd_date between p_start_date and p_end_date
),
ofd_facts as (
  select
    ae.id as agent_user_id,
    count(*)::int as ofd_orders,
    count(*) filter (
      where not f.journey_delivered
        and not f.journey_rto
        and (
          f.journey_ndr1
          or f.journey_ndr2
          or f.journey_ndr3
          or f.journey_ndr4
          or f.journey_ofd_to_ndr
        )
    )::int as ofd_to_ndr_orders,
    count(*) filter (where f.journey_rto and not f.journey_delivered)::int as ofd_to_rto_orders,
    count(*) filter (
      where f.journey_ndr1
         or f.journey_ndr2
         or f.journey_ndr3
         or f.journey_ndr4
         or f.journey_ofd_to_ndr
    )::int as ndr_base_orders,
    count(*) filter (where f.journey_delivered)::int as ofd_delivered_orders,
    count(*) filter (
      where not f.journey_delivered
        and not f.journey_rto
        and not (
          f.journey_ndr1
          or f.journey_ndr2
          or f.journey_ndr3
          or f.journey_ndr4
          or f.journey_ofd_to_ndr
        )
    )::int as ofd_pending_orders,
    count(*) filter (
      where (f.journey_ndr1 or f.journey_ndr2 or f.journey_ndr3 or f.journey_ndr4 or f.journey_ofd_to_ndr)
        and f.journey_delivered
    )::int as ndr_to_delivered_orders,
    count(*) filter (
      where (f.journey_ndr1 or f.journey_ndr2 or f.journey_ndr3 or f.journey_ndr4 or f.journey_ofd_to_ndr)
        and f.journey_rto
    )::int as ndr_to_rto_orders,
    round(
      100.0 * count(*) filter (where f.journey_delivered)::numeric
      / nullif(count(*), 0),
      2
    ) as ofd_to_delivered_pct,
    round(
      100.0 * count(*) filter (
        where not f.journey_delivered
          and not f.journey_rto
          and (
            f.journey_ndr1
            or f.journey_ndr2
            or f.journey_ndr3
            or f.journey_ndr4
            or f.journey_ofd_to_ndr
          )
      )::numeric
      / nullif(count(*), 0),
      2
    ) as ofd_to_ndr_pct,
    round(
      100.0 * count(*) filter (where f.journey_rto and not f.journey_delivered)::numeric
      / nullif(count(*), 0),
      2
    ) as ofd_to_rto_pct,
    round(
      100.0 * count(*) filter (
        where not f.journey_delivered
          and not f.journey_rto
          and not (
            f.journey_ndr1
            or f.journey_ndr2
            or f.journey_ndr3
            or f.journey_ndr4
            or f.journey_ofd_to_ndr
          )
      )::numeric
      / nullif(count(*), 0),
      2
    ) as ofd_pending_pct,
    round(
      100.0 * count(*) filter (
        where (f.journey_ndr1 or f.journey_ndr2 or f.journey_ndr3 or f.journey_ndr4 or f.journey_ofd_to_ndr)
          and f.journey_delivered
      )::numeric
      / nullif(count(*) filter (
        where f.journey_ndr1
           or f.journey_ndr2
           or f.journey_ndr3
           or f.journey_ndr4
           or f.journey_ofd_to_ndr
      ), 0),
      2
    ) as ndr_to_delivered_pct,
    round(
      100.0 * count(*) filter (
        where (f.journey_ndr1 or f.journey_ndr2 or f.journey_ndr3 or f.journey_ndr4 or f.journey_ofd_to_ndr)
          and f.journey_rto
      )::numeric
      / nullif(count(*) filter (
        where f.journey_ndr1
           or f.journey_ndr2
           or f.journey_ndr3
           or f.journey_ndr4
           or f.journey_ofd_to_ndr
      ), 0),
      2
    ) as ndr_to_rto_pct
  from public.report_order_facts f
  join active_emps ae
    on f.ofd_agent_user_id = ae.id
    or (
      f.ofd_agent_user_id is null
      and public.normalize_agent_name(f.ofd_agent_name) = ae.name_key
    )
  where f.ofd_date between p_start_date and p_end_date
  group by ae.id
),
latest_assignments as (
  select
    a.agent_user_id,
    a.team_code,
    a.position_index,
    a.id as assignment_id,
    a.assignment_date,
    row_number() over (
      partition by a.agent_user_id
      order by a.assignment_date desc, a.updated_at desc, a.id desc
    ) as row_num
  from public.daily_agent_team_assignments a
  where a.assignment_date <= p_end_date
),
assignments_in_range as (
  select
    la.agent_user_id,
    la.team_code,
    la.position_index,
    la.assignment_id,
    jsonb_build_array(to_jsonb(la.assignment_date)) as assignment_dates
  from latest_assignments la
  where la.row_num = 1
),
agent_metrics as (
  select
    ar.team_code,
    ar.position_index,
    ar.assignment_id,
    ar.assignment_dates,
    ae.id as agent_user_id,
    ae.employee_name as agent_name,
    coalesce(oz.inbound_total, 0) as inbound_total,
    coalesce(oz.inbound_answered, 0) as inbound_answered,
    coalesce(oz.inbound_abandoned, 0) as inbound_abandoned,
    case
      when coalesce(oz.inbound_answered, 0) + coalesce(oz.inbound_abandoned, 0) = 0 then 0
      else round(100.0 * coalesce(oz.inbound_answered, 0)::numeric / (coalesce(oz.inbound_answered, 0) + coalesce(oz.inbound_abandoned, 0)), 2)
    end as inbound_answer_pct,
    coalesce(oz.outbound_total, 0) as outbound_total,
    coalesce(oz.outbound_answered, 0) as outbound_answered,
    coalesce(oz.outbound_not_answered, 0) as outbound_not_answered,
    case
      when coalesce(oz.outbound_total, 0) = 0 then 0
      else round(100.0 * coalesce(oz.outbound_answered, 0)::numeric / coalesce(oz.outbound_total, 0), 2)
    end as outbound_answer_pct,
    coalesce(oz.talk_time_seconds, 0) as talk_time_seconds,
    coalesce(op.productive_seconds, 0) as productive_seconds,
    coalesce(kw.kwik_assigned, 0) as kwik_assigned,
    coalesce(kw.kwik_resolved, 0) as kwik_resolved,
    kw.avg_frt_seconds,
    kw.rated_ticket_count,
    kw.average_rating,
    kw.csat_percentage,
    coalesce(cf.cod_confirmed, 0) as cod_confirmed,
    coalesce(cf.cod_c2p, 0) as cod_c2p,
    coalesce(cf.cod_cancelled, 0) as cod_cancelled,
    coalesce(cf.cod_rto, 0) as cod_rto,
    coalesce(cf.cod_rto_pct, 0) as cod_rto_pct,
    coalesce(cf.cod_recovered, 0) as cod_recovered,
    coalesce(cf.cod_net, 0) as cod_net,
    coalesce(af.abc_total_orders, 0) as abc_total_orders,
    coalesce(af.abc_cod_orders, 0) as abc_cod_orders,
    coalesce(af.abc_prepaid_orders, 0) as abc_prepaid_orders,
    coalesce(af.abc_total_order_value, 0)::numeric(12,2) as abc_total_order_value,
    coalesce(ofd.ofd_to_delivered_pct, 0) as ofd_to_delivered_pct,
    coalesce(ofd.ofd_to_ndr_pct, 0) as ofd_to_ndr_pct,
    coalesce(ofd.ofd_to_rto_pct, 0) as ofd_to_rto_pct,
    coalesce(ofd.ofd_pending_orders, 0) as ofd_pending_orders,
    coalesce(ofd.ofd_pending_pct, 0) as ofd_pending_pct,
    coalesce(ofd.ndr_to_delivered_pct, 0) as ndr_to_delivered_pct,
    coalesce(ofd.ndr_to_rto_pct, 0) as ndr_to_rto_pct,
    coalesce(ops.ops_net_orders, 0) as ops_net_orders,
    coalesce(ops.ops_punched_orders, 0) as ops_punched_orders,
    coalesce(ops.ops_orders_picked_up, 0) as ops_orders_picked_up,
    coalesce(ops.ops_pickup_24h_pct, 0) as ops_pickup_24h_pct,
    coalesce(ops.ops_pickup_48h_pct, 0) as ops_pickup_48h_pct
  from assignments_in_range ar
  join active_emps ae on ae.id = ar.agent_user_id
  left join oz_calls oz on oz.name_key = ae.name_key
  left join oz_prod op on op.name_key = ae.name_key
  left join kwik kw on kw.name_key = ae.name_key
  left join cod_facts cf on cf.agent_user_id = ae.id
  left join abc_facts af on af.agent_user_id = ae.id
  left join ofd_facts ofd on ofd.agent_user_id = ae.id
  left join ops_facts ops on ops.agent_user_id = ae.id
),
team_rows as (
  select
    am.team_code,
    jsonb_agg(
      jsonb_build_object(
        'agent_user_id', am.agent_user_id,
        'agent_name', am.agent_name,
        'assignment_id', am.assignment_id,
        'assignment_dates', am.assignment_dates,
        'position_index', am.position_index,
        'metrics', jsonb_build_object(
          'inbound_total', am.inbound_total,
          'inbound_answered', am.inbound_answered,
          'inbound_abandoned', am.inbound_abandoned,
          'inbound_answer_pct', am.inbound_answer_pct,
          'outbound_total', am.outbound_total,
          'outbound_answered', am.outbound_answered,
          'outbound_not_answered', am.outbound_not_answered,
          'outbound_answer_pct', am.outbound_answer_pct,
          'talk_time_seconds', am.talk_time_seconds,
          'productive_seconds', am.productive_seconds,
          'kwik_assigned', am.kwik_assigned,
          'kwik_resolved', am.kwik_resolved,
          'avg_frt_seconds', am.avg_frt_seconds,
          'rated_ticket_count', am.rated_ticket_count,
          'average_rating', am.average_rating,
          'csat_percentage', am.csat_percentage,
          'cod_confirmed', am.cod_confirmed,
          'cod_c2p', am.cod_c2p,
          'cod_cancelled', am.cod_cancelled,
          'cod_rto', am.cod_rto,
          'cod_rto_pct', am.cod_rto_pct,
          'cod_recovered', am.cod_recovered,
          'cod_net', am.cod_net,
          'abc_total_orders', am.abc_total_orders,
          'abc_cod_orders', am.abc_cod_orders,
          'abc_prepaid_orders', am.abc_prepaid_orders,
          'abc_total_order_value', am.abc_total_order_value,
          'ofd_to_delivered_pct', am.ofd_to_delivered_pct,
          'ofd_to_ndr_pct', am.ofd_to_ndr_pct,
          'ofd_to_rto_pct', am.ofd_to_rto_pct,
          'ofd_pending_orders', am.ofd_pending_orders,
          'ofd_pending_pct', am.ofd_pending_pct,
          'ndr_to_delivered_pct', am.ndr_to_delivered_pct,
          'ndr_to_rto_pct', am.ndr_to_rto_pct,
          'ops_net_orders', am.ops_net_orders,
          'ops_punched_orders', am.ops_punched_orders,
          'ops_orders_picked_up', am.ops_orders_picked_up,
          'ops_pickup_24h_pct', am.ops_pickup_24h_pct,
          'ops_pickup_48h_pct', am.ops_pickup_48h_pct
        )
      )
      order by am.position_index, am.agent_name
    ) as agents,
    jsonb_build_object(
      'agent_count', count(*),
      'inbound_total', sum(am.inbound_total)::int,
      'inbound_answered', sum(am.inbound_answered)::int,
      'inbound_abandoned', sum(am.inbound_abandoned)::int,
      'outbound_total', sum(am.outbound_total)::int,
      'outbound_answered', sum(am.outbound_answered)::int,
      'outbound_not_answered', sum(am.outbound_not_answered)::int,
      'talk_time_seconds', sum(am.talk_time_seconds)::int,
      'productive_seconds', sum(am.productive_seconds)::int,
      'kwik_assigned', sum(am.kwik_assigned)::int,
      'kwik_resolved', sum(am.kwik_resolved)::int,
      'avg_frt_seconds', round(avg(am.avg_frt_seconds)::numeric, 2),
      'rated_ticket_count', sum(am.rated_ticket_count)::int,
      'average_rating', round(avg(am.average_rating)::numeric, 2),
      'csat_percentage', round(avg(am.csat_percentage)::numeric, 2),
      'cod_confirmed', sum(am.cod_confirmed)::int,
      'cod_c2p', sum(am.cod_c2p)::int,
      'cod_cancelled', sum(am.cod_cancelled)::int,
      'cod_rto', sum(am.cod_rto)::int,
      'cod_rto_pct',
        round(
          100.0 * sum(am.cod_rto)::numeric
          / nullif(sum(am.cod_confirmed - am.cod_cancelled), 0),
          2
        ),
      'cod_recovered', sum(am.cod_recovered)::int,
      'cod_net', sum(am.cod_net)::int,
      'abc_total_orders', sum(am.abc_total_orders)::int,
      'abc_cod_orders', sum(am.abc_cod_orders)::int,
      'abc_prepaid_orders', sum(am.abc_prepaid_orders)::int,
      'abc_total_order_value', coalesce(sum(am.abc_total_order_value), 0)::numeric(12,2),
      'ofd_to_delivered_pct', round(avg(am.ofd_to_delivered_pct)::numeric, 2),
      'ofd_to_ndr_pct', round(avg(am.ofd_to_ndr_pct)::numeric, 2),
      'ofd_to_rto_pct', round(avg(am.ofd_to_rto_pct)::numeric, 2),
      'ofd_pending_orders', sum(am.ofd_pending_orders)::int,
      'ofd_pending_pct', round(avg(am.ofd_pending_pct)::numeric, 2),
      'ndr_to_delivered_pct', round(avg(am.ndr_to_delivered_pct)::numeric, 2),
      'ndr_to_rto_pct', round(avg(am.ndr_to_rto_pct)::numeric, 2),
      'ops_net_orders', sum(am.ops_net_orders)::int,
      'ops_punched_orders', sum(am.ops_punched_orders)::int,
      'ops_orders_picked_up', sum(am.ops_orders_picked_up)::int,
      'ops_pickup_24h_pct', round(avg(am.ops_pickup_24h_pct)::numeric, 2),
      'ops_pickup_48h_pct', round(avg(am.ops_pickup_48h_pct)::numeric, 2)
    ) as totals
  from agent_metrics am
  group by am.team_code
)
select jsonb_build_object(
  'start_date', p_start_date,
  'end_date', p_end_date,
  'active_users', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', ae.id,
        'name', ae.employee_name
      )
      order by ae.employee_name
    )
    from active_emps ae
  ), '[]'::jsonb),
  'teams', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'team_code', td.team_code,
        'team_name', td.team_name,
        'agents', coalesce(tr.agents, '[]'::jsonb),
        'totals', coalesce(tr.totals, '{}'::jsonb)
      )
      order by td.sort_order
    )
    from (values
      ('DISPATCH_OPS', 'DISPATCH OPS', 1),
      ('OFD_NDR_RTO', 'OFD / NDR / RTO', 2),
      ('COD', 'COD', 3),
      ('ABC', 'ABC', 4),
      ('CS', 'CS', 5)
    ) as td(team_code, team_name, sort_order)
    left join team_rows tr on tr.team_code = td.team_code
  ), '[]'::jsonb),
  'ofd_summary', coalesce((
    select jsonb_build_object(
      'ofd_orders', s.ofd_orders,
      'ofd_to_delivered_orders', s.ofd_to_delivered_orders,
      'ofd_to_ndr_orders', s.ofd_to_ndr_orders,
      'ofd_to_rto_orders', s.ofd_to_rto_orders,
      'ofd_pending_orders', s.ofd_pending_orders,
      'ndr_base_orders', s.ndr_base_orders,
      'ndr_to_delivered_orders', s.ndr_to_delivered_orders,
      'ndr_to_rto_orders', s.ndr_to_rto_orders,
      'ofd_to_delivered_pct', s.ofd_to_delivered_pct,
      'ofd_to_ndr_pct', s.ofd_to_ndr_pct,
      'ofd_to_rto_pct', s.ofd_to_rto_pct,
      'ofd_pending_pct', s.ofd_pending_pct,
      'ndr_to_delivered_pct', s.ndr_to_delivered_pct,
      'ndr_to_rto_pct', s.ndr_to_rto_pct
    )
    from ofd_team_summary s
  ), '{}'::jsonb),
  'notes', jsonb_build_object(
    'midnight_sessions', coalesce((select sum(midnight_sessions) from oz_prod), 0)
  )
);
$$;
