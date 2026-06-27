drop function if exists public.get_cod_confirmation_orders_paginated(
  text, date, date, boolean, text, text, integer, integer
);

drop function if exists public.get_cod_confirmation_orders_paginated(
  text, date, date, text, text, integer, integer
);

drop function if exists public.get_cod_confirmation_orders_paginated(
  text, date, date, text, text, text, integer, integer
);

drop function if exists public.get_cod_confirmation_orders_paginated(
  text, date, date, text, text, text, text, text, integer, integer
);

drop function if exists public.get_cod_confirmation_orders_paginated(
  text, date, date, text, text, text, text, text, uuid, text, integer, integer
);

drop function if exists public.get_cod_confirmation_orders_paginated(
  text, text, text, text, text, text, text, uuid, text, integer, integer, text
);

create or replace function public.get_cod_confirmation_orders_paginated(
  p_search text default '',
  p_date_from date default null,
  p_date_to date default null,
  p_payment_filter text default 'COD_ONLY',
  p_fulfillment_filter text default 'UNFULFILLED',
  p_active_filter text default 'ACTIVE',
  p_remark text default 'ALL',
  p_view text default 'CONFIRMATION',
  p_confirm_status text default 'ALL',
  p_current_user_id uuid default null,
  p_current_user_role text default null,
  p_page integer default 1,
  p_page_size integer default 50,
  p_sort_dir text default 'asc'
)
returns jsonb
language sql
stable
as $$
with params as (
  select
    trim(coalesce(p_search, '')) as search,
    p_date_from as date_from,
    p_date_to as date_to,
    case
      when p_date_from is not null then (p_date_from::timestamp at time zone 'Asia/Kolkata')
    end as start_at,
    case
      when p_date_to is not null then ((p_date_to + 1)::timestamp at time zone 'Asia/Kolkata')
    end as end_at,
    upper(trim(coalesce(p_payment_filter, 'ALL'))) as payment_filter,
    upper(trim(coalesce(p_fulfillment_filter, 'UNFULFILLED'))) as fulfillment_filter,
    upper(trim(coalesce(p_active_filter, 'ACTIVE'))) as active_filter,
    upper(trim(coalesce(p_remark, 'ALL'))) as remark,
    upper(trim(coalesce(p_view, 'CONFIRMATION'))) as view,
    upper(trim(coalesce(p_confirm_status, 'ALL'))) as confirm_status,
    upper(trim(coalesce(p_current_user_role, ''))) as current_user_role,
    p_current_user_id as current_user_id,
    greatest(coalesce(p_page, 1), 1) as page,
    least(greatest(coalesce(p_page_size, 50), 1), 1000) as page_size,
    case when lower(trim(coalesce(p_sort_dir, 'asc'))) = 'desc' then 'desc' else 'asc' end as sort_dir
),
normalized_orders as (
  select
    mo.*,
    upper(trim(coalesce(mo.current_status, ''))) as normalized_current_status
  from public.master_orders mo
),
base_filtered as (
  select
    mo.id,
    mo.order_id_clean,
    mo.order_id,
    mo.order_date,
    mo.customer_name,
    mo.phone,
    mo.payment_method,
    mo.courier_service,
    mo.awb,
    mo.current_status,
    mo.cancelled_at,
    mo.cod_confirm_remark,
    mo.cod_confirm_note,
    mo.cod_confirm_agent_name,
    mo.cod_confirm_agent_user_id,
    mo.cod_confirm_updated_at,
    mo.cod_confirmed_by,
    mo.cod_confirmed_user_id,
    mo.cod_confirmed_at,
    mo.c2p_converted,
    mo.c2p_new_order_created,
    mo.c2p_shopify_order_id,
    mo.cod_rto_converted_by,
    mo.cod_rto_converted_at,
    mo.cancelled_retry_converted,
    mo.cancelled_retry_remark,
    mo.cancelled_retry_note,
    mo.cancelled_retry_order_id,
    mo.cancelled_retry_agent_name,
    mo.cancelled_retry_agent_user_id,
    mo.cancelled_retry_updated_at,
    mo.cod_assigned_to_user_id,
    mo.cod_assigned_to_name,
    mo.cod_assigned_view,
    mo.cod_assigned_at,
    case
      when p.view = 'RETRY' then mo.cancelled_retry_updated_at is not null
      when p.view = 'CONVERSION' then mo.cod_rto_converted_at is not null
      else mo.cod_confirm_updated_at is not null
    end as is_done_for_view,
    mo.normalized_current_status
  from normalized_orders mo
  cross join params p
  where
    (
      p.search = ''
      or coalesce(mo.order_id_clean, '') ilike '%' || p.search || '%'
      or coalesce(mo.order_id, '') ilike '%' || p.search || '%'
      or coalesce(mo.awb, '') ilike '%' || p.search || '%'
      or coalesce(mo.phone, '') ilike '%' || p.search || '%'
      or coalesce(mo.customer_name, '') ilike '%' || p.search || '%'
    )
    and (
      p.payment_filter = 'ALL'
      or (
        p.payment_filter = 'COD_ONLY'
        and upper(coalesce(mo.payment_method, 'UNKNOWN')) in ('COD', 'PARTIALLY PAID')
      )
      or (
        p.payment_filter = 'COD'
        and upper(coalesce(mo.payment_method, 'UNKNOWN')) = 'COD'
      )
      or (
        p.payment_filter = 'PARTIALLY PAID'
        and upper(coalesce(mo.payment_method, 'UNKNOWN')) = 'PARTIALLY PAID'
      )
      or (
        p.payment_filter = 'UNKNOWN'
        and upper(coalesce(mo.payment_method, 'UNKNOWN')) = 'UNKNOWN'
      )
    )
    and (
      p.start_at is null
      or (mo.order_date is not null and mo.order_date >= p.start_at)
    )
    and (
      p.end_at is null
      or (mo.order_date is not null and mo.order_date < p.end_at)
    )
    and (
      p.fulfillment_filter = 'ALL'
      or upper(coalesce(mo.shopify_status, 'UNKNOWN')) = p.fulfillment_filter
    )
    and (
      p.view = 'RETRY'
      or p.active_filter = 'ALL'
      or (p.active_filter = 'ACTIVE' and mo.cancelled_at is null)
      or (p.active_filter = 'CANCELLED' and mo.cancelled_at is not null)
    )
    and (
      p.current_user_role = 'ADMIN'
      or mo.cod_assigned_to_user_id is null
      or mo.cod_assigned_to_user_id = p.current_user_id
    )
    and (
      p.view <> 'RETRY'
      or upper(trim(coalesce(mo.cod_confirm_remark, ''))) = 'CANCELLED ON SHOPIFY'
      or mo.cancelled_at is not null
    )
    and (
      p.view <> 'CONFIRMATION'
      or nullif(trim(coalesce(mo.awb, '')), '') is null
    )
    and (
      p.view <> 'CONVERSION'
      or (
        mo.normalized_current_status = 'RTO'
        or mo.normalized_current_status = 'RTO IN TRANSIT'
        or mo.normalized_current_status = 'RETURNING_TO_ORIGIN'
        or mo.normalized_current_status = 'RETURNED_TO_ORIGIN'
        or mo.normalized_current_status = 'RTO DELIVERED'
        or mo.normalized_current_status = 'RTO_DELIVERED'
        or mo.normalized_current_status like '%RTO%'
        or mo.normalized_current_status like '%RETURN%'
        or mo.normalized_current_status like '%LOST%'
        or mo.normalized_current_status like '%UNTRACEABLE%'
        or mo.normalized_current_status like '%DAMAGED%'
        or mo.normalized_current_status = 'REACHED BACK AT_SELLER_CITY'
      )
    )
    and (
      p.remark = 'ALL'
      or upper(trim(coalesce(mo.cod_confirm_remark, ''))) = p.remark
    )
),
filtered as (
  select *
  from base_filtered bf
  cross join params p
  where
    case p.confirm_status
      when 'COD_CONFIRMED' then bf.is_done_for_view
      when 'NOT_CONFIRMED' then not bf.is_done_for_view
      else true
    end
),
summary_scope as (
  select
    mo.*,
    case
      when p.view = 'RETRY' then mo.cancelled_retry_updated_at is not null
      when p.view = 'CONVERSION' then mo.cod_rto_converted_at is not null
      else mo.cod_confirm_updated_at is not null
    end as is_done_for_view
  from normalized_orders mo
  cross join params p
  where
    (
      p.search = ''
      or coalesce(mo.order_id_clean, '') ilike '%' || p.search || '%'
      or coalesce(mo.order_id, '') ilike '%' || p.search || '%'
      or coalesce(mo.awb, '') ilike '%' || p.search || '%'
      or coalesce(mo.phone, '') ilike '%' || p.search || '%'
      or coalesce(mo.customer_name, '') ilike '%' || p.search || '%'
    )
    and (
      p.payment_filter = 'ALL'
      or (
        p.payment_filter = 'COD_ONLY'
        and upper(coalesce(mo.payment_method, 'UNKNOWN')) in ('COD', 'PARTIALLY PAID')
      )
      or (
        p.payment_filter = 'COD'
        and upper(coalesce(mo.payment_method, 'UNKNOWN')) = 'COD'
      )
      or (
        p.payment_filter = 'PARTIALLY PAID'
        and upper(coalesce(mo.payment_method, 'UNKNOWN')) = 'PARTIALLY PAID'
      )
      or (
        p.payment_filter = 'UNKNOWN'
        and upper(coalesce(mo.payment_method, 'UNKNOWN')) = 'UNKNOWN'
      )
    )
    and (
      p.start_at is null
      or (mo.order_date is not null and mo.order_date >= p.start_at)
    )
    and (
      p.end_at is null
      or (mo.order_date is not null and mo.order_date < p.end_at)
    )
    and (
      p.fulfillment_filter = 'ALL'
      or upper(coalesce(mo.shopify_status, 'UNKNOWN')) = p.fulfillment_filter
    )
    and (
      p.view = 'RETRY'
      or p.active_filter = 'ALL'
      or (p.active_filter = 'ACTIVE' and mo.cancelled_at is null)
      or (p.active_filter = 'CANCELLED' and mo.cancelled_at is not null)
    )
    and (
      p.view <> 'RETRY'
      or upper(trim(coalesce(mo.cod_confirm_remark, ''))) = 'CANCELLED ON SHOPIFY'
      or mo.cancelled_at is not null
    )
    and (
      p.view <> 'CONFIRMATION'
      or nullif(trim(coalesce(mo.awb, '')), '') is null
    )
    and (
      p.view <> 'CONVERSION'
      or (
        mo.normalized_current_status = 'RTO'
        or mo.normalized_current_status = 'RTO IN TRANSIT'
        or mo.normalized_current_status = 'RETURNING_TO_ORIGIN'
        or mo.normalized_current_status = 'RETURNED_TO_ORIGIN'
        or mo.normalized_current_status = 'RTO DELIVERED'
        or mo.normalized_current_status = 'RTO_DELIVERED'
        or mo.normalized_current_status like '%RTO%'
        or mo.normalized_current_status like '%RETURN%'
        or mo.normalized_current_status like '%LOST%'
        or mo.normalized_current_status like '%UNTRACEABLE%'
        or mo.normalized_current_status like '%DAMAGED%'
        or mo.normalized_current_status = 'REACHED BACK AT_SELLER_CITY'
      )
    )
    and (
      p.remark = 'ALL'
      or upper(trim(coalesce(mo.cod_confirm_remark, ''))) = p.remark
    )
    and (
      case p.confirm_status
        when 'COD_CONFIRMED' then
          case
            when p.view = 'RETRY' then mo.cancelled_retry_updated_at is not null
            when p.view = 'CONVERSION' then mo.cod_rto_converted_at is not null
            else mo.cod_confirm_updated_at is not null
          end
        when 'NOT_CONFIRMED' then
          not case
            when p.view = 'RETRY' then mo.cancelled_retry_updated_at is not null
            when p.view = 'CONVERSION' then mo.cod_rto_converted_at is not null
            else mo.cod_confirm_updated_at is not null
          end
        else true
      end
    )
),
ranked as (
  select
    f.*,
    case
      when upper(trim(coalesce((select view from params), 'CONFIRMATION'))) = 'RETRY'
        then f.cancelled_retry_updated_at
      when upper(trim(coalesce((select view from params), 'CONFIRMATION'))) = 'CONVERSION'
        then coalesce(f.cod_rto_converted_at, f.cod_confirm_updated_at, f.cod_confirmed_at)
      else coalesce(f.cod_confirm_updated_at, f.cod_confirmed_at)
    end as relevant_action_at,
    case
      when (
        case
          when upper(trim(coalesce((select view from params), 'CONFIRMATION'))) = 'RETRY'
            then f.cancelled_retry_updated_at
          when upper(trim(coalesce((select view from params), 'CONFIRMATION'))) = 'CONVERSION'
            then coalesce(f.cod_rto_converted_at, f.cod_confirm_updated_at, f.cod_confirmed_at)
          else coalesce(f.cod_confirm_updated_at, f.cod_confirmed_at)
        end
      ) is not null
      and (
        (
          case
            when upper(trim(coalesce((select view from params), 'CONFIRMATION'))) = 'RETRY'
              then f.cancelled_retry_updated_at
            when upper(trim(coalesce((select view from params), 'CONFIRMATION'))) = 'CONVERSION'
              then coalesce(f.cod_rto_converted_at, f.cod_confirm_updated_at, f.cod_confirmed_at)
            else coalesce(f.cod_confirm_updated_at, f.cod_confirmed_at)
          end
        ) at time zone 'Asia/Kolkata'
      )::date = (now() at time zone 'Asia/Kolkata')::date
      then true
      else false
    end as done_today
  from filtered f
),
summary as (
  select
  count(*)::int as team_total_count,
  count(*) filter (where is_done_for_view)::int as cod_confirmed_count,
  count(*) filter (where not is_done_for_view)::int as not_confirmed_count,
  count(*) filter (where cod_confirmed_at is not null and cancelled_at is not null)::int as cancelled_cod_confirmed_count,
  count(*) filter (where upper(trim(coalesce(cod_confirm_remark, ''))) = 'ON HOLD')::int as on_hold_count,
  (
    select count(*)::int
    from summary_scope c
    where upper(trim(coalesce(c.c2p_converted, ''))) = 'YES'
  ) as c2p_converted_count
  from summary_scope
),
total as (
  select count(*)::int as total_count from ranked
),
paged as (
  select *
  from ranked
  order by
    done_today asc,
    case when (select sort_dir from params) = 'asc' then order_date end asc nulls last,
    case when (select sort_dir from params) = 'desc' then order_date end desc nulls last,
    order_id_clean asc
  offset (select (page - 1) * page_size from params)
  limit (select page_size from params)
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'totalMatchingCount', (select team_total_count from summary),
    'baseTotalCount', (select team_total_count from summary),
    'teamTotalCount', (select team_total_count from summary),
    'codConfirmedCount', (select cod_confirmed_count from summary),
    'notConfirmedCount', (select not_confirmed_count from summary),
    'cancelledCodConfirmedCount', (select cancelled_cod_confirmed_count from summary),
    'onHoldCount', (select on_hold_count from summary),
    'c2pConvertedCount', (select c2p_converted_count from summary)
  ),
  'totalCount', (select total_count from total),
  'page', (select page from params),
  'pageSize', (select page_size from params),
  'totalPages', case
    when (select page_size from params) > 0
      then ceil((select total_count from total)::numeric / (select page_size from params))::int
    else 0
  end,
  'data', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'order_id_clean', p.order_id_clean,
        'order_id', p.order_id,
        'order_date', p.order_date,
        'customer_name', p.customer_name,
        'phone', p.phone,
        'payment_method', p.payment_method,
        'courier_service', p.courier_service,
        'awb', p.awb,
        'current_status', p.current_status,
        'cancelled_at', p.cancelled_at,
        'cod_confirm_remark', p.cod_confirm_remark,
        'cod_confirm_note', p.cod_confirm_note,
        'cod_confirm_agent_name', p.cod_confirm_agent_name,
        'cod_confirm_agent_user_id', p.cod_confirm_agent_user_id,
        'cod_confirm_updated_at', p.cod_confirm_updated_at,
        'cod_confirmed_by', p.cod_confirmed_by,
        'cod_confirmed_user_id', p.cod_confirmed_user_id,
        'cod_confirmed_at', p.cod_confirmed_at,
        'cod_assigned_to_user_id', p.cod_assigned_to_user_id,
        'cod_assigned_to_name', p.cod_assigned_to_name,
        'cod_assigned_view', p.cod_assigned_view,
        'cod_assigned_at', p.cod_assigned_at,
        'cod_assigned_to_me', p.cod_assigned_to_user_id is not null and p.cod_assigned_to_user_id = (select current_user_id from params),
        'c2p_converted', p.c2p_converted,
        'c2p_new_order_created', p.c2p_new_order_created,
        'c2p_shopify_order_id', p.c2p_shopify_order_id,
        'cod_rto_converted_by', p.cod_rto_converted_by,
        'cod_rto_converted_at', p.cod_rto_converted_at,
        'cancelled_retry_converted', p.cancelled_retry_converted,
        'cancelled_retry_remark', p.cancelled_retry_remark,
        'cancelled_retry_note', p.cancelled_retry_note,
        'cancelled_retry_order_id', p.cancelled_retry_order_id,
        'cancelled_retry_agent_name', p.cancelled_retry_agent_name,
        'cancelled_retry_agent_user_id', p.cancelled_retry_agent_user_id,
        'cancelled_retry_updated_at', p.cancelled_retry_updated_at,
        'done_today', p.done_today,
        'relevant_action_at', p.relevant_action_at
      )
      order by
        p.done_today asc,
        case when (select sort_dir from params) = 'asc' then p.order_date end asc nulls last,
        case when (select sort_dir from params) = 'desc' then p.order_date end desc nulls last,
        p.order_id_clean asc
    )
    from paged p
  ), '[]'::jsonb)
);
$$;

notify pgrst, 'reload schema';
