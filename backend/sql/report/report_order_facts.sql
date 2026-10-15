drop function if exists public.refresh_report_order_facts(text[], date, date);

create table if not exists public.report_order_facts (
  order_id_clean text primary key,
  order_id text not null,
  order_date timestamptz not null,
  order_date_ist date not null,
  customer_name text,
  phone text,
  payment_method text,
  payment_group text not null,
  city text,
  state text,
  pincode text,
  order_total numeric(14,2),
  shopify_taxes_total numeric(14,2) not null default 0,
  shopify_lineitem_qty_total numeric(14,2) not null default 0,
  shopify_lineitem_qty_parsed_count integer not null default 0,
  courier_service text,
  awb text,
  shopify_status text,
  current_status text,
  cancelled_at timestamptz,
  cod_confirm_remark text,
  cod_confirm_updated_at timestamptz,
  cod_confirmed_at timestamptz,
  current_is_cancelled boolean not null default false,
  current_is_rto boolean not null default false,
  current_is_delivered boolean not null default false,
  current_final_status text not null,
  is_c2p boolean not null default false,
  cod_cancel_reason_offer_not_applied boolean not null default false,
  cod_cancel_reason_customer_cancelled boolean not null default false,
  cod_cancel_reason_pincode_nonfunctional boolean not null default false,
  cod_cancel_reason_client_asked_to_cancel boolean not null default false,
  cod_cancel_reason_product_colour_change boolean not null default false,
  cancellation_tag text,
  cod_agent_user_ids uuid[] not null default '{}'::uuid[],
  abc_agent_user_ids uuid[] not null default '{}'::uuid[],
  punched_by_name text,
  punched_by_user_id uuid,
  punched_at timestamptz,
  punched_date date,
  punched_isodow smallint,
  quick_dispatch_by_name text,
  quick_dispatch_by_user_id uuid,
  quick_dispatch_at timestamptz,
  quick_dispatch_days numeric(12,4),
  pickup_date text,
  pickup_dt date,
  pickup_date_gap_days integer,
  journey_ofd boolean not null default false,
  journey_ndr1 boolean not null default false,
  journey_ndr2 boolean not null default false,
  journey_ndr3 boolean not null default false,
  journey_ndr4 boolean not null default false,
  journey_ofd_to_ndr boolean not null default false,
  journey_rto boolean not null default false,
  journey_delivered boolean not null default false,
  journey_rto_manual_dispatch boolean not null default false,
  journey_rto_new_order_created boolean not null default false,
  journey_rto_recovery boolean not null default false,
  journey_resolved boolean not null default false,
  journey_event_count integer not null default 0,
  ofd_date date,
  ofd_ts timestamptz,
  ofd_agent_user_id uuid,
  ofd_agent_name text,
  ofd_agent_role text,
  latest_event_type text,
  latest_event_status text,
  latest_event_at timestamptz,
  latest_agent_user_id uuid,
  latest_agent_name text,
  latest_agent_role text,
  refreshed_at timestamptz not null default now()
);

alter table public.report_order_facts
  add column if not exists cod_cancel_reason_offer_not_applied boolean not null default false,
  add column if not exists cod_cancel_reason_customer_cancelled boolean not null default false,
  add column if not exists cod_cancel_reason_pincode_nonfunctional boolean not null default false,
  add column if not exists cod_cancel_reason_client_asked_to_cancel boolean not null default false,
  add column if not exists cod_cancel_reason_product_colour_change boolean not null default false,
  add column if not exists cancellation_tag text,
  add column if not exists cod_confirm_remark text,
  add column if not exists cod_confirm_updated_at timestamptz,
  add column if not exists cod_confirmed_at timestamptz,
  add column if not exists shopify_taxes_total numeric(14,2) not null default 0,
  add column if not exists shopify_lineitem_qty_total numeric(14,2) not null default 0,
  add column if not exists shopify_lineitem_qty_parsed_count integer not null default 0;

create index if not exists idx_report_order_facts_order_date_ist
  on public.report_order_facts (order_date_ist desc);

create index if not exists idx_report_order_facts_order_date
  on public.report_order_facts (order_date desc, order_id_clean);

create index if not exists idx_report_order_facts_payment_group
  on public.report_order_facts (payment_group);

create index if not exists idx_report_order_facts_current_status
  on public.report_order_facts (current_status);

create index if not exists idx_report_order_facts_cod_agent_user_ids
  on public.report_order_facts using gin (cod_agent_user_ids);

create index if not exists idx_report_order_facts_abc_agent_user_ids
  on public.report_order_facts using gin (abc_agent_user_ids);

create index if not exists idx_report_order_facts_punched_date
  on public.report_order_facts (punched_date desc);

create index if not exists idx_report_order_facts_punched_by_user_id
  on public.report_order_facts (punched_by_user_id);

create index if not exists idx_report_order_facts_ofd_date
  on public.report_order_facts (ofd_date desc);

create index if not exists idx_report_order_facts_ofd_agent_user_id
  on public.report_order_facts (ofd_agent_user_id);

create or replace function public.refresh_report_order_facts(
  p_order_ids text[] default null,
  p_from_date date default null,
  p_to_date date default null
)
returns void
language plpgsql
security definer
as $$
begin
  if p_order_ids is null and p_from_date is null and p_to_date is null then
    truncate table public.report_order_facts;
  else
    delete from public.report_order_facts rof
    where (p_order_ids is not null and rof.order_id_clean = any (p_order_ids))
       or (
         p_order_ids is null
         and (
           p_from_date is null
           or rof.order_date >= (p_from_date::timestamp at time zone 'Asia/Kolkata')
         )
         and (
           p_to_date is null
           or rof.order_date < ((p_to_date + 1)::timestamp at time zone 'Asia/Kolkata')
         )
       );
  end if;

  insert into public.report_order_facts (
    order_id_clean,
    order_id,
    order_date,
    order_date_ist,
    customer_name,
    phone,
    payment_method,
    payment_group,
    city,
    state,
    pincode,
    order_total,
    shopify_taxes_total,
    shopify_lineitem_qty_total,
    shopify_lineitem_qty_parsed_count,
    courier_service,
    awb,
    shopify_status,
    current_status,
    cancelled_at,
    cod_confirm_remark,
    cod_confirm_updated_at,
    cod_confirmed_at,
    current_is_cancelled,
    current_is_rto,
    current_is_delivered,
    current_final_status,
    is_c2p,
    cod_cancel_reason_offer_not_applied,
    cod_cancel_reason_customer_cancelled,
    cod_cancel_reason_pincode_nonfunctional,
    cod_cancel_reason_client_asked_to_cancel,
    cod_cancel_reason_product_colour_change,
    cancellation_tag,
    cod_agent_user_ids,
    abc_agent_user_ids,
    punched_by_name,
    punched_by_user_id,
    punched_at,
    punched_date,
    punched_isodow,
    quick_dispatch_by_name,
    quick_dispatch_by_user_id,
    quick_dispatch_at,
    quick_dispatch_days,
    pickup_date,
    pickup_dt,
    pickup_date_gap_days,
    journey_ofd,
    journey_ndr1,
    journey_ndr2,
    journey_ndr3,
    journey_ndr4,
    journey_ofd_to_ndr,
    journey_rto,
    journey_delivered,
    journey_rto_manual_dispatch,
    journey_rto_new_order_created,
    journey_rto_recovery,
    journey_resolved,
    journey_event_count,
    ofd_date,
    ofd_ts,
    ofd_agent_user_id,
    ofd_agent_name,
    ofd_agent_role,
    latest_event_type,
    latest_event_status,
    latest_event_at,
    latest_agent_user_id,
    latest_agent_name,
    latest_agent_role,
    refreshed_at
  )
  with ist_bounds as (
    select
      case
        when p_from_date is not null then ((p_from_date::timestamp at time zone 'Asia/Kolkata') at time zone 'UTC')
      end as start_at,
      case
        when p_to_date is not null then (((p_to_date + 1)::timestamp at time zone 'Asia/Kolkata') at time zone 'UTC')
      end as end_at
  ),
  master_scope as (
    select
      mo.*
    from public.master_orders mo
    where (
      p_order_ids is null
      or mo.order_id_clean = any (p_order_ids)
    )
      and (
        p_order_ids is not null
        or (select start_at from ist_bounds) is null
        or mo.order_date >= (select start_at from ist_bounds)
      )
      and (
        p_order_ids is not null
        or (select end_at from ist_bounds) is null
        or mo.order_date < (select end_at from ist_bounds)
      )
  ),
  master_order_keys as (
    select distinct
      order_id_clean
    from master_scope
  ),
  shopify_scope as (
    select
      s.*,
      coalesce(
        nullif(trim(s.order_id_clean), ''),
        replace(replace(trim(coalesce(s.name, '')), '#', ''), ' ', '')
      ) as normalized_order_id_clean
    from public.shopify s
    join master_order_keys mok
      on mok.order_id_clean = coalesce(
        nullif(trim(s.order_id_clean), ''),
        replace(replace(trim(coalesce(s.name, '')), '#', ''), ' ', '')
      )
  ),
  shopify_order_rollup as (
    select
      ss.normalized_order_id_clean as order_id_clean,
      min(ss.created_at) as shopify_created_at,
      coalesce(max(coalesce(nullif(trim(ss.taxes::text), ''), '0')::numeric(14,2)), 0)::numeric(14,2) as shopify_taxes_total,
      coalesce(sum(parsed.ordered_qty), 0)::numeric(14,2) as shopify_lineitem_qty_total,
      count(parsed.ordered_qty)::int as shopify_lineitem_qty_parsed_count
    from shopify_scope ss
    left join lateral (
      select (m[2])::numeric(14,2) as ordered_qty
      from regexp_split_to_table(coalesce(ss.lineitem_sku_details, ''), '\s*,\s*') as x(line_item_text)
      cross join lateral regexp_match(
        replace(replace(trim(x.line_item_text), chr(215), 'x'), 'X', 'x'),
        '^\s*(.*?)\s*x\s*([0-9]+(?:\.[0-9]+)?)\s*$'
      ) as m
    ) parsed on true
    where ss.created_at is not null
    group by ss.normalized_order_id_clean
  ),
  candidate_orders as (
    select distinct on (ms.order_id_clean)
      ms.order_id_clean,
      ms.order_id,
      coalesce(sor.shopify_created_at, ms.order_date) as order_date,
      (coalesce(sor.shopify_created_at, ms.order_date) at time zone 'Asia/Kolkata')::date as order_date_ist,
      ms.customer_name,
      ms.phone,
      ms.payment_method,
      upper(trim(coalesce(ms.payment_method, ''))) as payment_group,
      ms.city,
      ms.state,
      ms.pincode,
      ms.order_total::numeric(14,2) as order_total,
      coalesce(sor.shopify_taxes_total, 0)::numeric(14,2) as shopify_taxes_total,
      coalesce(sor.shopify_lineitem_qty_total, 0)::numeric(14,2) as shopify_lineitem_qty_total,
      coalesce(sor.shopify_lineitem_qty_parsed_count, 0)::int as shopify_lineitem_qty_parsed_count,
      ms.courier_service,
      ms.awb,
      ms.shopify_status,
      ms.current_status,
      ms.cancelled_at,
      ms.cod_confirm_remark,
      ms.cod_confirm_updated_at,
      ms.cod_confirmed_at,
      ms.punched_by_name,
      ms.punched_by_user_id,
      ms.punched_at,
      (ms.punched_at at time zone 'Asia/Kolkata')::date as punched_date,
      extract(isodow from (ms.punched_at at time zone 'Asia/Kolkata'))::int as punched_isodow,
      ms.quick_dispatch_by_name,
      ms.quick_dispatch_by_user_id,
      ms.quick_dispatch_at,
      extract(epoch from (ms.quick_dispatch_at - ms.punched_at)) / 86400 as quick_dispatch_days,
      ms.pickup_date,
      case
        when ms.pickup_date ~ '^\d{2}-\d{2}-\d{4}$'
        then to_date(ms.pickup_date, 'DD-MM-YYYY')
      end as pickup_dt,
      case
        when ms.cancelled_at is not null
          and trim(coalesce(ms.cancelled_at::text, '')) <> ''
        then true
        else false
      end as current_is_cancelled,
      case
        when upper(trim(coalesce(ms.current_status, ''))) in (
          'RTO',
          'RTO IN TRANSIT',
          'RTO_IN_TRANSIT',
          'RTO DELIVERED',
          'RTO_DELIVERED',
          'RTO ACKNOWLEDGED',
          'RTO_ACKNOWLEDGED',
          'RTO NDR',
          'RETURN DELIVERED',
          'RETURN PENDING',
          'RETURNING_TO_ORIGIN',
          'RETURNED_TO_ORIGIN',
          'REACHED BACK AT_SELLER_CITY',
          'REACHED BACK AT SELLER CITY',
          'DESTROYED',
          'LOST'
        )
        then true
        else false
      end as current_is_rto,
      (
        upper(trim(coalesce(ms.current_status, ''))) = 'DELIVERED'
        or (
          upper(trim(coalesce(ms.current_status, ''))) = 'FULFILLED'
          and upper(trim(coalesce(ms.courier_service, ''))) = 'OTHER'
          and not (
            ms.cancelled_at is not null
            and trim(coalesce(ms.cancelled_at::text, '')) <> ''
          )
          and upper(trim(coalesce(ms.current_status, ''))) not in (
            'RTO',
            'RTO IN TRANSIT',
            'RTO_IN_TRANSIT',
            'RTO DELIVERED',
            'RTO_DELIVERED',
            'RTO ACKNOWLEDGED',
            'RTO_ACKNOWLEDGED',
            'RTO NDR',
            'RETURN DELIVERED',
            'RETURN PENDING',
            'RETURNING_TO_ORIGIN',
            'RETURNED_TO_ORIGIN',
            'REACHED BACK AT_SELLER_CITY',
            'REACHED BACK AT SELLER CITY',
            'DESTROYED',
            'LOST'
          )
        )
      ) as current_is_delivered,
      case
        when upper(trim(coalesce(ms.current_status, ''))) in (
          'RTO',
          'RTO IN TRANSIT',
          'RTO_IN_TRANSIT',
          'RTO DELIVERED',
          'RTO_DELIVERED',
          'RTO ACKNOWLEDGED',
          'RTO_ACKNOWLEDGED',
          'RTO NDR',
          'RETURN DELIVERED',
          'RETURN PENDING',
          'RETURNING_TO_ORIGIN',
          'RETURNED_TO_ORIGIN',
          'REACHED BACK AT_SELLER_CITY',
          'REACHED BACK AT SELLER CITY',
          'DESTROYED',
          'LOST'
        )
        then 'RTO'
        when ms.cancelled_at is not null
          and trim(coalesce(ms.cancelled_at::text, '')) <> ''
        then 'Cancelled'
        when upper(trim(coalesce(ms.current_status, ''))) = 'DELIVERED'
          or (
            upper(trim(coalesce(ms.current_status, ''))) = 'FULFILLED'
            and upper(trim(coalesce(ms.courier_service, ''))) = 'OTHER'
          )
        then 'Delivered'
        else 'Not RTO'
      end as current_final_status
    from master_scope ms
    left join shopify_order_rollup sor
      on sor.order_id_clean = ms.order_id_clean
    order by
      ms.order_id_clean,
      coalesce(sor.shopify_created_at, ms.order_date) desc nulls last,
      ms.cancelled_at desc nulls last,
      ms.order_id desc
  ),
  tag_rollup as (
    select
      x.order_id_clean,
      string_agg(x.tag, ', ' order by x.tag) as tags
    from (
      select distinct
        ss.normalized_order_id_clean as order_id_clean,
        t.tag
      from shopify_scope ss
      cross join lateral unnest(public.shopify_tag_tokens(coalesce(ss.tags, ''))) as t(tag)
    ) x
    group by x.order_id_clean
  ),
  payment_rollup as (
    select
      ss.normalized_order_id_clean as order_id_clean,
      max(nullif(trim(coalesce(ss.payment_method, '')), '')) as shopify_payment_method
    from shopify_scope ss
    group by ss.normalized_order_id_clean
  ),
  shopify_rollup as (
    select
      coalesce(t.order_id_clean, p.order_id_clean) as order_id_clean,
      t.tags,
      p.shopify_payment_method
    from tag_rollup t
    full outer join payment_rollup p
      on p.order_id_clean = t.order_id_clean
  ),
  journey_base as (
    select
      co.order_id_clean,
      coalesce(jb.ofd, false) as ofd,
      coalesce(jb.ndr1, false) as ndr1,
      coalesce(jb.ndr2, false) as ndr2,
      coalesce(jb.ndr3, false) as ndr3,
      coalesce(jb.ndr4, false) as ndr4,
      coalesce(jb.ofd_to_ndr, false) as ofd_to_ndr,
      coalesce(jb.rto, false) as rto,
      coalesce(jb.delivered, false) as journey_delivered,
      coalesce(jb.rto_manual_dispatch, false) as rto_manual_dispatch,
      coalesce(jb.rto_new_order_created, false) as rto_new_order_created,
      coalesce(jb.rto_recovery, false) as rto_recovery,
      coalesce(jb.resolved, false) as resolved,
      coalesce(jb.journey_event_count, 0) as journey_event_count,
      jb.latest_event_type,
      jb.latest_event_status,
      jb.latest_event_at,
      jb.latest_agent_user_id,
      jb.latest_agent_name,
      jb.latest_agent_role
    from candidate_orders co
    left join lateral (
      with event_base as (
        select
          jl.id,
          jl.order_id_clean,
          jl.event_date,
          jl.event_type,
          upper(trim(coalesce(jl.event_status, jl.event_type, ''))) as event_status_norm,
          jl.ndr_attempt_count,
          jl.previous_event_type,
          sum(case when jl.event_type = 'NDR' then 1 else 0 end) over (
            partition by jl.order_id_clean
            order by coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp), jl.id
            rows between unbounded preceding and current row
          ) as ndr_sequence_no,
          jl.transition_code,
          jl.attributed_agent_user_id,
          jl.attributed_agent_name,
          jl.attributed_agent_role,
          coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp) as event_ts
        from public.order_journey_logs jl
        where jl.order_id_clean = co.order_id_clean
          and not exists (
            select 1
            from public.deleted_journey_events dje
            where dje.order_id_clean = jl.order_id_clean
              and dje.event_date = jl.event_date
              and dje.event_type = jl.event_type
              and coalesce(dje.transition_code, '') = coalesce(jl.transition_code, '')
          )
      ),
      latest_event as (
        select distinct on (order_id_clean)
          order_id_clean,
          event_type as latest_event_type,
          event_status_norm as latest_event_status,
          event_ts as latest_event_at,
          attributed_agent_user_id as latest_agent_user_id,
          attributed_agent_name as latest_agent_name,
          attributed_agent_role as latest_agent_role
        from event_base
        order by order_id_clean, event_ts desc, id desc
      ),
      agg as (
        select
          order_id_clean,
          bool_or(event_type = 'OFD') as ofd,
          bool_or(event_type = 'NDR' and coalesce(ndr_attempt_count, ndr_sequence_no) = 1) as ndr1,
          bool_or(event_type = 'NDR' and coalesce(ndr_attempt_count, ndr_sequence_no) = 2) as ndr2,
          bool_or(event_type = 'NDR' and coalesce(ndr_attempt_count, ndr_sequence_no) = 3) as ndr3,
          bool_or(event_type = 'NDR' and coalesce(ndr_attempt_count, ndr_sequence_no) >= 4) as ndr4,
          bool_or(
            transition_code = 'OFD_TO_NDR'
            or (event_type = 'NDR' and previous_event_type = 'OFD')
          ) as ofd_to_ndr,
          bool_or(event_type = 'RTO') as rto,
          bool_or(event_type = 'DELIVERED' or event_status_norm in ('DELIVERED', 'FULFILLED')) as delivered,
          bool_or(event_type = 'RTO_MANUAL_DISPATCH') as rto_manual_dispatch,
          bool_or(event_type = 'RTO_NEW_ORDER_CREATED') as rto_new_order_created,
          count(*)::int as journey_event_count
        from event_base
        group by order_id_clean
      )
      select
        a.ofd,
        a.ndr1,
        a.ndr2,
        a.ndr3,
        a.ndr4,
        a.ofd_to_ndr,
        a.rto,
        a.delivered,
        a.rto_manual_dispatch,
        a.rto_new_order_created,
        a.rto_manual_dispatch or a.rto_new_order_created as rto_recovery,
        a.delivered or a.rto_manual_dispatch or a.rto_new_order_created as resolved,
        a.journey_event_count,
        le.latest_event_type,
        le.latest_event_status,
        le.latest_event_at,
        le.latest_agent_user_id,
        le.latest_agent_name,
        le.latest_agent_role
      from agg a
      left join latest_event le
        on le.order_id_clean = a.order_id_clean
    ) jb on true
  ),
  journey_ofd as (
    select
      co.order_id_clean,
      ofd.first_ofd_date as ofd_date,
      ofd.first_ofd_ts as ofd_ts,
      ofd.resolved_agent_user_id as ofd_agent_user_id,
      ofd.resolved_agent_name as ofd_agent_name,
      ofd.resolved_agent_role as ofd_agent_role
    from candidate_orders co
    left join lateral (
      select
        first_ofd.ofd_date as first_ofd_date,
        first_ofd.ofd_ts as first_ofd_ts,
        resolved.id as resolved_agent_user_id,
        coalesce(first_ofd.attributed_agent_name, resolved.employee_name) as resolved_agent_name,
        coalesce(first_ofd.attributed_agent_role, resolved.user_role) as resolved_agent_role
      from (
        select
          jl.attributed_agent_user_id,
          jl.attributed_agent_name,
          jl.attributed_agent_role,
          coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp) as ofd_ts,
          jl.event_date as ofd_date
        from public.order_journey_logs jl
        where jl.order_id_clean = co.order_id_clean
          and jl.event_type = 'OFD'
          and not exists (
            select 1
            from public.deleted_journey_events dje
            where dje.order_id_clean = jl.order_id_clean
              and dje.event_date = jl.event_date
              and dje.event_type = jl.event_type
              and coalesce(dje.transition_code, '') = coalesce(jl.transition_code, '')
          )
        order by coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp), jl.id
        limit 1
      ) first_ofd
      left join lateral (
        select eu.*
        from public.employee_users eu
        where eu.is_active = true
          and (
            eu.id = first_ofd.attributed_agent_user_id
            or lower(trim(coalesce(eu.employee_name, ''))) = lower(trim(coalesce(first_ofd.attributed_agent_name, '')))
            or lower(trim(coalesce(eu.email, ''))) = lower(trim(coalesce(first_ofd.attributed_agent_name, '')))
          )
        order by case when eu.id = first_ofd.attributed_agent_user_id then 0 else 1 end, eu.employee_name
        limit 1
      ) resolved on true
    ) ofd on true
  )
  select
    co.order_id_clean,
    co.order_id,
    co.order_date,
    co.order_date_ist,
    co.customer_name,
    co.phone,
    coalesce(sl.shopify_payment_method, co.payment_method) as payment_method,
    case
      when upper(trim(coalesce(sl.shopify_payment_method, co.payment_method, ''))) in ('PARTIALLY PAID', 'PARTIALLY_PAID') then 'PARTIALLY PAID'
      when upper(trim(coalesce(sl.shopify_payment_method, co.payment_method, ''))) = 'COD' then 'COD'
      else 'PREPAID'
    end as payment_group,
    co.city,
    co.state,
    co.pincode,
    co.order_total,
    co.shopify_taxes_total,
    co.shopify_lineitem_qty_total,
    co.shopify_lineitem_qty_parsed_count,
    co.courier_service,
    co.awb,
    co.shopify_status,
    co.current_status,
    co.cancelled_at,
    co.cod_confirm_remark,
    co.cod_confirm_updated_at,
    co.cod_confirmed_at,
    co.current_is_cancelled,
    co.current_is_rto,
    co.current_is_delivered,
    co.current_final_status,
    exists (
      select 1
      from public.employee_users eu
      where eu.is_active = true
        and coalesce(cardinality(eu.cod_c2p_tags), 0) > 0
        and public.shopify_tags_contains_any(
          coalesce(sl.tags, ''),
          eu.cod_c2p_tags
        )
    ) as is_c2p,
    coalesce(cr.cod_cancel_reason_offer_not_applied, false) as cod_cancel_reason_offer_not_applied,
    coalesce(cr.cod_cancel_reason_customer_cancelled, false) as cod_cancel_reason_customer_cancelled,
    coalesce(cr.cod_cancel_reason_pincode_nonfunctional, false) as cod_cancel_reason_pincode_nonfunctional,
    coalesce(cr.cod_cancel_reason_client_asked_to_cancel, false) as cod_cancel_reason_client_asked_to_cancel,
    coalesce(cr.cod_cancel_reason_product_colour_change, false) as cod_cancel_reason_product_colour_change,
    cr.cancellation_tag,
    coalesce(cod_match.agent_ids, '{}'::uuid[]) as cod_agent_user_ids,
    coalesce(abc_match.agent_ids, '{}'::uuid[]) as abc_agent_user_ids,
    co.punched_by_name,
    co.punched_by_user_id,
    co.punched_at,
    co.punched_date,
    co.punched_isodow,
    co.quick_dispatch_by_name,
    co.quick_dispatch_by_user_id,
    co.quick_dispatch_at,
    co.quick_dispatch_days,
    co.pickup_date,
    co.pickup_dt,
    case
      when co.punched_at is not null and co.pickup_dt is not null
      then co.pickup_dt - (co.punched_at at time zone 'Asia/Kolkata')::date
    end as pickup_date_gap_days,
    coalesce(jb.ofd, false) as journey_ofd,
    coalesce(jb.ndr1, false) as journey_ndr1,
    coalesce(jb.ndr2, false) as journey_ndr2,
    coalesce(jb.ndr3, false) as journey_ndr3,
    coalesce(jb.ndr4, false) as journey_ndr4,
    coalesce(jb.ofd_to_ndr, false) as journey_ofd_to_ndr,
    coalesce(jb.rto, false) as journey_rto,
    coalesce(jb.journey_delivered, false) as journey_delivered,
    coalesce(jb.rto_manual_dispatch, false) as journey_rto_manual_dispatch,
    coalesce(jb.rto_new_order_created, false) as journey_rto_new_order_created,
    coalesce(jb.rto_recovery, false) as journey_rto_recovery,
    coalesce(jb.resolved, false) as journey_resolved,
    coalesce(jb.journey_event_count, 0) as journey_event_count,
    jo.ofd_date,
    jo.ofd_ts,
    jo.ofd_agent_user_id,
    jo.ofd_agent_name,
    jo.ofd_agent_role,
    jb.latest_event_type,
    jb.latest_event_status,
    jb.latest_event_at,
    jb.latest_agent_user_id,
    jb.latest_agent_name,
    jb.latest_agent_role,
    now() as refreshed_at
  from candidate_orders co
  left join shopify_rollup sl
    on sl.order_id_clean = co.order_id_clean
  left join lateral (
    select
      public.shopify_tags_contains_any(coalesce(sl.tags, ''), array['offer_not_applied']) as cod_cancel_reason_offer_not_applied,
      public.shopify_tags_contains_any(coalesce(sl.tags, ''), array['Customer_Cancelled']) as cod_cancel_reason_customer_cancelled,
      public.shopify_tags_contains_any(coalesce(sl.tags, ''), array['Pincode_Nonfunctional']) as cod_cancel_reason_pincode_nonfunctional,
      public.shopify_tags_contains_any(coalesce(sl.tags, ''), array['CX_asked_to_cancel']) as cod_cancel_reason_client_asked_to_cancel,
      public.shopify_tags_contains_any(coalesce(sl.tags, ''), array['prod/color_changeby_cx']) as cod_cancel_reason_product_colour_change,
      (
        select case
          when lower(trim(tag)) in ('c2p_cancelled', 'c2p-order-cancelled') then 'C2P_Cancelled'
          when lower(trim(tag)) = 'cod_cancelled' then 'COD_CANCELLED'
          when lower(trim(tag)) in ('cx_nc', 'cx_asked_to_cancel') then 'CX_NC'
          when lower(trim(tag)) = 'prod/color_changeby_cx' then 'Prod/color_changeby_cx'
          when lower(trim(tag)) = 'offer_not_applied' then 'Offer_Not_Applied'
          when lower(trim(tag)) = 'customer_cancelled' then 'Customer_Cancelled'
          when lower(trim(tag)) = 'pincode_nonfunctional' then 'Pincode_Nonfunctional'
          when lower(trim(tag)) like '%cancel%' then 'Customer_Cancelled'
        end
        from unnest(string_to_array(coalesce(sl.tags, ''), ',')) as tags(tag)
        where lower(trim(tag)) like '%cancel%'
           or lower(trim(tag)) in ('cx_nc', 'cx_asked_to_cancel', 'prod/color_changeby_cx', 'offer_not_applied', 'pincode_nonfunctional')
        order by case
          when lower(trim(tag)) in ('c2p_cancelled', 'c2p-order-cancelled') then 1
          when lower(trim(tag)) = 'cod_cancelled' then 2
          when lower(trim(tag)) in ('cx_nc', 'cx_asked_to_cancel') then 3
          when lower(trim(tag)) = 'prod/color_changeby_cx' then 4
          when lower(trim(tag)) = 'offer_not_applied' then 5
          when lower(trim(tag)) = 'customer_cancelled' then 6
          when lower(trim(tag)) = 'pincode_nonfunctional' then 7
          else 8
        end
        limit 1
      ) as cancellation_tag
  ) cr on true
  left join journey_base jb
    on jb.order_id_clean = co.order_id_clean
  left join journey_ofd jo
    on jo.order_id_clean = co.order_id_clean
  left join lateral (
    select coalesce(array_agg(eu.id order by eu.employee_name), '{}'::uuid[]) as agent_ids
    from public.employee_users eu
    where eu.is_active = true
      and coalesce(cardinality(eu.cod_report_tags), 0) > 0
      and (
        public.shopify_tags_contains_any(coalesce(sl.tags, ''), eu.cod_report_tags)
        or public.shopify_tags_contains_any(
          coalesce(sl.tags, ''),
          eu.cod_c2p_tags
        )
      )
  ) cod_match on true
  left join lateral (
    select coalesce(array_agg(eu.id order by eu.employee_name), '{}'::uuid[]) as agent_ids
    from public.employee_users eu
    where eu.is_active = true
      and coalesce(cardinality(eu.abc_report_tags), 0) > 0
      and public.shopify_tags_contains_any(coalesce(sl.tags, ''), eu.abc_report_tags)
  ) abc_match on true
  on conflict (order_id_clean) do update set
    order_id = excluded.order_id,
    order_date = excluded.order_date,
    order_date_ist = excluded.order_date_ist,
    customer_name = excluded.customer_name,
    phone = excluded.phone,
    payment_method = excluded.payment_method,
    payment_group = excluded.payment_group,
    city = excluded.city,
    state = excluded.state,
    pincode = excluded.pincode,
    order_total = excluded.order_total,
    shopify_taxes_total = excluded.shopify_taxes_total,
    shopify_lineitem_qty_total = excluded.shopify_lineitem_qty_total,
    shopify_lineitem_qty_parsed_count = excluded.shopify_lineitem_qty_parsed_count,
    courier_service = excluded.courier_service,
    awb = excluded.awb,
    shopify_status = excluded.shopify_status,
    current_status = excluded.current_status,
    cancelled_at = excluded.cancelled_at,
    cod_confirm_remark = excluded.cod_confirm_remark,
    cod_confirm_updated_at = excluded.cod_confirm_updated_at,
    cod_confirmed_at = excluded.cod_confirmed_at,
    current_is_cancelled = excluded.current_is_cancelled,
    current_is_rto = excluded.current_is_rto,
    current_is_delivered = excluded.current_is_delivered,
    current_final_status = excluded.current_final_status,
    is_c2p = excluded.is_c2p,
    cod_cancel_reason_offer_not_applied = excluded.cod_cancel_reason_offer_not_applied,
    cod_cancel_reason_customer_cancelled = excluded.cod_cancel_reason_customer_cancelled,
    cod_cancel_reason_pincode_nonfunctional = excluded.cod_cancel_reason_pincode_nonfunctional,
    cod_cancel_reason_client_asked_to_cancel = excluded.cod_cancel_reason_client_asked_to_cancel,
    cod_cancel_reason_product_colour_change = excluded.cod_cancel_reason_product_colour_change,
    cancellation_tag = excluded.cancellation_tag,
    cod_agent_user_ids = excluded.cod_agent_user_ids,
    abc_agent_user_ids = excluded.abc_agent_user_ids,
    punched_by_name = excluded.punched_by_name,
    punched_by_user_id = excluded.punched_by_user_id,
    punched_at = excluded.punched_at,
    punched_date = excluded.punched_date,
    punched_isodow = excluded.punched_isodow,
    quick_dispatch_by_name = excluded.quick_dispatch_by_name,
    quick_dispatch_by_user_id = excluded.quick_dispatch_by_user_id,
    quick_dispatch_at = excluded.quick_dispatch_at,
    quick_dispatch_days = excluded.quick_dispatch_days,
    pickup_date = excluded.pickup_date,
    pickup_dt = excluded.pickup_dt,
    pickup_date_gap_days = excluded.pickup_date_gap_days,
    journey_ofd = excluded.journey_ofd,
    journey_ndr1 = excluded.journey_ndr1,
    journey_ndr2 = excluded.journey_ndr2,
    journey_ndr3 = excluded.journey_ndr3,
    journey_ndr4 = excluded.journey_ndr4,
    journey_ofd_to_ndr = excluded.journey_ofd_to_ndr,
    journey_rto = excluded.journey_rto,
    journey_delivered = excluded.journey_delivered,
    journey_rto_manual_dispatch = excluded.journey_rto_manual_dispatch,
    journey_rto_new_order_created = excluded.journey_rto_new_order_created,
    journey_rto_recovery = excluded.journey_rto_recovery,
    journey_resolved = excluded.journey_resolved,
    journey_event_count = excluded.journey_event_count,
    ofd_date = excluded.ofd_date,
    ofd_ts = excluded.ofd_ts,
    ofd_agent_user_id = excluded.ofd_agent_user_id,
    ofd_agent_name = excluded.ofd_agent_name,
    ofd_agent_role = excluded.ofd_agent_role,
    latest_event_type = excluded.latest_event_type,
    latest_event_status = excluded.latest_event_status,
    latest_event_at = excluded.latest_event_at,
    latest_agent_user_id = excluded.latest_agent_user_id,
    latest_agent_name = excluded.latest_agent_name,
    latest_agent_role = excluded.latest_agent_role,
    refreshed_at = excluded.refreshed_at;
end;
$$;
