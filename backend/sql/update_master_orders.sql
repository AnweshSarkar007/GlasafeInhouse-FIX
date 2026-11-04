drop function if exists public.update_master_orders();

create or replace function public.update_master_orders(p_order_ids text[] default null)
returns text[]
language plpgsql
as $function$
declare
  v_changed_order_ids text[];
begin
  /*
    One master sync function only.
    - p_order_ids lets API syncs update just the orders they touched.
    - null preserves full-refresh behavior for manual maintenance.
    - DISTINCT ON avoids the older row_number() cost.
    - ON CONFLICT ... WHERE skips rewriting unchanged rows.
  */

  with latest_shopify as (
    select distinct on (s.order_id_clean)
      s.*
    from public.shopify s
    where s.order_id_clean is not null
      and (
        p_order_ids is null
        or s.order_id_clean = any (p_order_ids)
      )
    order by
      s.order_id_clean,
      s.updated_at desc nulls last,
      s.created_at desc nulls last,
      s.auto_id desc
  ),
  latest_delhivery as (
    select distinct on (d.reference_no)
      d.*
    from public.delhivery d
    where d.reference_no is not null
      and trim(d.reference_no) <> ''
      and (
        p_order_ids is null
        or d.reference_no = any (p_order_ids)
      )
    order by
      d.reference_no,
      d.synced_at desc nulls last,
      d.delivered_date desc nulls last,
      d.attempt_count desc nulls last,
      d.dispatch_count desc nulls last,
      d.waybill desc nulls last
  ),
  latest_shadowfax as (
    select distinct on (sf.client_order_id)
      sf.*
    from public.shadowfax sf
    where sf.client_order_id is not null
      and trim(sf.client_order_id) <> ''
      and (
        p_order_ids is null
        or sf.client_order_id = any (p_order_ids)
      )
    order by
      sf.client_order_id,
      sf.last_status_updated_at desc nulls last,
      sf.synced_at desc nulls last,
      sf.awb desc nulls last
  ),
  latest_shiprocket as (
    select distinct on (sr.order_id_clean)
      sr.*
    from public.shiprocket sr
    where sr.order_id_clean is not null
      and trim(sr.order_id_clean) <> ''
      and (
        p_order_ids is null
        or sr.order_id_clean = any (p_order_ids)
      )
    order by
      sr.order_id_clean,
      sr.synced_at desc nulls last,
      sr.order_delivered_date desc nulls last,
      sr.awb_code desc nulls last
  ),
  source_rows as (
    select
      s.order_id_clean,
      s.name as order_id,
      s.created_at as order_date,
      s.customer_name,

      coalesce(
        nullif(trim(s.shipping_phone), ''),
        nullif(trim(s.billing_phone), ''),
        nullif(trim(s.phone), '')
      ) as phone,

      s.payment_method,
      s.shipping_city as city,
      s.shipping_province as state,
      s.shipping_zip as pincode,

      case
        when trim(coalesce(s.total::text, '')) ~ '^[0-9]+(\.[0-9]+)?$'
        then trim(s.total::text)::numeric
        else null
      end as order_total,

      s.fulfillment_status as shopify_status,
      s.financial_status as shopify_financial_status,
      s.cancelled_at,
      s.tracking_link,

      case
        when d.reference_no is not null then 'DELHIVERY'
        when sf.client_order_id is not null then 'SHADOWFAX'
        when sr.order_id_clean is not null then 'SHIPROCKET'
        else s.delivery_partner
      end as courier_service,

      case
        when d.reference_no is not null then d.waybill
        when sf.client_order_id is not null then sf.awb
        when sr.order_id_clean is not null then sr.awb_code
        else s.tracking_number
      end as awb,

      case
        when d.reference_no is not null
          then coalesce(d.final_status, d.current_status)
        when sf.client_order_id is not null
          then coalesce(sf.final_status, sf.status, sf.order_status)
        when sr.order_id_clean is not null
          then coalesce(sr.final_status, sr.status)
        else s.current_status
      end as current_status,

      case
        when d.reference_no is not null then coalesce(d.attempt_count, 0)
        when sf.client_order_id is not null then coalesce(sf.no_of_attempts, 0)
        else 0
      end as attempt_count,

      case
        when d.reference_no is not null then coalesce(d.dispatch_count, 0)
        else 0
      end as dispatch_count,

      courier.pickup_date,
      courier.delivered_date,

      case
        when courier.pickup_ts is null then null
        when courier.delivered_ts is not null then courier.delivered_ts::date - courier.pickup_ts::date
        else current_date - courier.pickup_ts::date
      end as transit_days

    from latest_shopify s

    left join latest_delhivery d
      on s.order_id_clean = d.reference_no

    left join latest_shadowfax sf
      on s.order_id_clean = sf.client_order_id

    left join latest_shiprocket sr
      on s.order_id_clean = sr.order_id_clean

    cross join lateral (
      select
        nullif(
          nullif(
            nullif(
              trim(
                coalesce(
                  nullif(trim(d.pickup_date), ''),
                  nullif(to_char(sf.picked_timestamp at time zone 'Asia/Kolkata', 'DD-MM-YYYY HH24:MI'), ''),
                  nullif(trim(sr.order_picked_up_date), '')
                )
              ),
              'N/A'
            ),
            'NA'
          ),
          ''
        ) as pickup_date,

        nullif(
          nullif(
            nullif(
              trim(
                coalesce(
                  nullif(trim(d.delivered_date), ''),
                  nullif(to_char(sf.delivery_date at time zone 'Asia/Kolkata', 'DD-MM-YYYY HH24:MI'), ''),
                  nullif(trim(sr.order_delivered_date), '')
                )
              ),
              'N/A'
            ),
            'NA'
          ),
          ''
        ) as delivered_date
    ) courier_raw

    cross join lateral (
      select
        courier_raw.pickup_date,
        courier_raw.delivered_date,

        case
          when courier_raw.pickup_date ~ '^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$'
          then to_timestamp(courier_raw.pickup_date, 'DD-MM-YYYY HH24:MI')
          when courier_raw.pickup_date ~ '^\d{2}-\d{2}-\d{4}$'
          then to_timestamp(courier_raw.pickup_date, 'DD-MM-YYYY')
          when courier_raw.pickup_date ~ '^\d{4}-\d{2}-\d{2}$'
          then courier_raw.pickup_date::timestamp
          else null
        end as pickup_ts,

        case
          when courier_raw.delivered_date ~ '^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$'
          then to_timestamp(courier_raw.delivered_date, 'DD-MM-YYYY HH24:MI')
          when courier_raw.delivered_date ~ '^\d{2}-\d{2}-\d{4}$'
          then to_timestamp(courier_raw.delivered_date, 'DD-MM-YYYY')
          when courier_raw.delivered_date ~ '^\d{4}-\d{2}-\d{2}$'
          then courier_raw.delivered_date::timestamp
          else null
        end as delivered_ts
    ) courier
  ),
  upserted as (
    insert into public.master_orders (
      order_id_clean,
      order_id,
      order_date,
      customer_name,
      phone,
      payment_method,
      city,
      state,
      pincode,
      order_total,
      shopify_status,
      shopify_financial_status,
      cancelled_at,
      tracking_link,
      courier_service,
      awb,
      current_status,
      attempt_count,
      dispatch_count,
      pickup_date,
      delivered_date,
      transit_days,
      updated_at
    )
    select
      sr.order_id_clean,
      sr.order_id,
      sr.order_date,
      sr.customer_name,
      sr.phone,
      sr.payment_method,
      sr.city,
      sr.state,
      sr.pincode,
      sr.order_total,
      sr.shopify_status,
      sr.shopify_financial_status,
      sr.cancelled_at,
      sr.tracking_link,
      sr.courier_service,
      sr.awb,
      sr.current_status,
      sr.attempt_count,
      sr.dispatch_count,
      sr.pickup_date,
      sr.delivered_date,
      sr.transit_days,
      now()
    from source_rows sr
    on conflict (order_id_clean)
    do update set
      order_id = excluded.order_id,
      order_date = excluded.order_date,
      customer_name = excluded.customer_name,
      phone = excluded.phone,
      payment_method = excluded.payment_method,
      city = excluded.city,
      state = excluded.state,
      pincode = excluded.pincode,
      order_total = excluded.order_total,
      shopify_status = excluded.shopify_status,
      shopify_financial_status = excluded.shopify_financial_status,
      cancelled_at = excluded.cancelled_at,
      tracking_link = excluded.tracking_link,
      courier_service = excluded.courier_service,
      awb = excluded.awb,
      current_status = excluded.current_status,
      attempt_count = excluded.attempt_count,
      dispatch_count = excluded.dispatch_count,
      pickup_date = excluded.pickup_date,
      delivered_date = excluded.delivered_date,
      transit_days = excluded.transit_days,
      updated_at = now()
    where
      master_orders.order_id is distinct from excluded.order_id
      or master_orders.order_date is distinct from excluded.order_date
      or master_orders.customer_name is distinct from excluded.customer_name
      or master_orders.phone is distinct from excluded.phone
      or master_orders.payment_method is distinct from excluded.payment_method
      or master_orders.city is distinct from excluded.city
      or master_orders.state is distinct from excluded.state
      or master_orders.pincode is distinct from excluded.pincode
      or master_orders.order_total is distinct from excluded.order_total
      or master_orders.shopify_status is distinct from excluded.shopify_status
      or master_orders.shopify_financial_status is distinct from excluded.shopify_financial_status
      or master_orders.cancelled_at is distinct from excluded.cancelled_at
      or master_orders.tracking_link is distinct from excluded.tracking_link
      or master_orders.courier_service is distinct from excluded.courier_service
      or master_orders.awb is distinct from excluded.awb
      or master_orders.current_status is distinct from excluded.current_status
      or master_orders.attempt_count is distinct from excluded.attempt_count
      or master_orders.dispatch_count is distinct from excluded.dispatch_count
      or master_orders.pickup_date is distinct from excluded.pickup_date
      or master_orders.delivered_date is distinct from excluded.delivered_date
      or master_orders.transit_days is distinct from excluded.transit_days
    returning order_id_clean
  )
  select coalesce(array_agg(order_id_clean), '{}'::text[])
  into v_changed_order_ids
  from upserted;

  return v_changed_order_ids;
end;
$function$;

revoke all on function public.update_master_orders(text[]) from public, anon, authenticated;
grant execute on function public.update_master_orders(text[]) to service_role;
