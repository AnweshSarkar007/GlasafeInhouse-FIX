CREATE OR REPLACE FUNCTION public.update_master_orders()
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN

  /*
    Performance notes:
    - DISTINCT ON is cheaper than ROW_NUMBER() here because we only need the
      latest Shopify row per order_id_clean.
    - The ON CONFLICT ... WHERE clause skips rewriting unchanged master_orders
      rows, which reduces write load while preserving all current behavior.
  */

  INSERT INTO master_orders (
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

  SELECT
      s.order_id_clean,
      s.name AS order_id,
      s.created_at AS order_date,
      s.customer_name,

      COALESCE(
          NULLIF(TRIM(s.shipping_phone), ''),
          NULLIF(TRIM(s.billing_phone), ''),
          NULLIF(TRIM(s.phone), '')
      ) AS phone,

      s.payment_method,
      s.shipping_city AS city,
      s.shipping_province AS state,
      s.shipping_zip AS pincode,

      CASE
          WHEN TRIM(COALESCE(s.total::text, '')) ~ '^[0-9]+(\.[0-9]+)?$'
          THEN TRIM(s.total::text)::numeric
          ELSE NULL
      END AS order_total,

      s.fulfillment_status AS shopify_status,
      s.financial_status AS shopify_financial_status,
      s.cancelled_at,
      s.tracking_link,

      CASE
          WHEN d.reference_no IS NOT NULL THEN 'DELHIVERY'
          WHEN sr.order_id_clean IS NOT NULL THEN 'SHIPROCKET'
          ELSE s.delivery_partner
      END AS courier_service,

      CASE
          WHEN d.reference_no IS NOT NULL THEN d.waybill
          WHEN sr.order_id_clean IS NOT NULL THEN sr.awb_code
          ELSE s.tracking_number
      END AS awb,

      CASE
          WHEN d.reference_no IS NOT NULL
              THEN COALESCE(d.final_status, d.current_status)
          WHEN sr.order_id_clean IS NOT NULL
              THEN COALESCE(sr.final_status, sr.status)
          ELSE s.current_status
      END AS current_status,

      CASE
          WHEN d.reference_no IS NOT NULL THEN COALESCE(d.attempt_count, 0)
          ELSE 0
      END AS attempt_count,

      CASE
          WHEN d.reference_no IS NOT NULL THEN COALESCE(d.dispatch_count, 0)
          ELSE 0
      END AS dispatch_count,

      courier.pickup_date,
      courier.delivered_date,

      CASE
          WHEN courier.pickup_ts IS NULL THEN NULL
          WHEN courier.delivered_ts IS NOT NULL THEN
              courier.delivered_ts::date - courier.pickup_ts::date
          ELSE
              CURRENT_DATE - courier.pickup_ts::date
      END AS transit_days,

      NOW() AS updated_at

  FROM (
      SELECT DISTINCT ON (s.order_id_clean)
          s.*
      FROM shopify s
      WHERE s.order_id_clean IS NOT NULL
      ORDER BY
          s.order_id_clean,
          s.updated_at DESC NULLS LAST,
          s.created_at DESC NULLS LAST,
          s.auto_id DESC
  ) s

  LEFT JOIN delhivery d
      ON s.order_id_clean = d.reference_no

  LEFT JOIN shiprocket sr
      ON s.order_id_clean = sr.order_id_clean

  CROSS JOIN LATERAL (
      SELECT
          NULLIF(
              NULLIF(
                  NULLIF(
                      TRIM(
                          COALESCE(
                              NULLIF(TRIM(d.pickup_date), ''),
                              NULLIF(TRIM(sr.order_picked_up_date), '')
                          )
                      ),
                      'N/A'
                  ),
                  'NA'
              ),
              ''
          ) AS pickup_date,

          NULLIF(
              NULLIF(
                  NULLIF(
                      TRIM(
                          COALESCE(
                              NULLIF(TRIM(d.delivered_date), ''),
                              NULLIF(TRIM(sr.order_delivered_date), '')
                          )
                      ),
                      'N/A'
                  ),
                  'NA'
              ),
              ''
          ) AS delivered_date
  ) courier_raw

  CROSS JOIN LATERAL (
      SELECT
          courier_raw.pickup_date,
          courier_raw.delivered_date,

          CASE
              WHEN courier_raw.pickup_date ~ '^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$'
              THEN to_timestamp(
                  courier_raw.pickup_date,
                  'DD-MM-YYYY HH24:MI'
              )

              WHEN courier_raw.pickup_date ~ '^\d{2}-\d{2}-\d{4}$'
              THEN to_timestamp(
                  courier_raw.pickup_date,
                  'DD-MM-YYYY'
              )

              WHEN courier_raw.pickup_date ~ '^\d{4}-\d{2}-\d{2}$'
              THEN courier_raw.pickup_date::timestamp

              ELSE NULL
          END AS pickup_ts,

          CASE
              WHEN courier_raw.delivered_date ~ '^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$'
              THEN to_timestamp(
                  courier_raw.delivered_date,
                  'DD-MM-YYYY HH24:MI'
              )

              WHEN courier_raw.delivered_date ~ '^\d{2}-\d{2}-\d{4}$'
              THEN to_timestamp(
                  courier_raw.delivered_date,
                  'DD-MM-YYYY'
              )

              WHEN courier_raw.delivered_date ~ '^\d{4}-\d{2}-\d{2}$'
              THEN courier_raw.delivered_date::timestamp

              ELSE NULL
          END AS delivered_ts
  ) courier

  ON CONFLICT (order_id_clean)
  DO UPDATE SET
      order_id = EXCLUDED.order_id,
      order_date = EXCLUDED.order_date,
      customer_name = EXCLUDED.customer_name,
      phone = EXCLUDED.phone,
      payment_method = EXCLUDED.payment_method,
      city = EXCLUDED.city,
      state = EXCLUDED.state,
      pincode = EXCLUDED.pincode,
      order_total = EXCLUDED.order_total,
      shopify_status = EXCLUDED.shopify_status,
      shopify_financial_status = EXCLUDED.shopify_financial_status,
      cancelled_at = EXCLUDED.cancelled_at,
      tracking_link = EXCLUDED.tracking_link,
      courier_service = EXCLUDED.courier_service,
      awb = EXCLUDED.awb,
      current_status = EXCLUDED.current_status,
      attempt_count = EXCLUDED.attempt_count,
      dispatch_count = EXCLUDED.dispatch_count,
      pickup_date = EXCLUDED.pickup_date,
      delivered_date = EXCLUDED.delivered_date,
      transit_days = EXCLUDED.transit_days,
      updated_at = NOW()
  WHERE
      master_orders.order_id IS DISTINCT FROM EXCLUDED.order_id
      OR master_orders.order_date IS DISTINCT FROM EXCLUDED.order_date
      OR master_orders.customer_name IS DISTINCT FROM EXCLUDED.customer_name
      OR master_orders.phone IS DISTINCT FROM EXCLUDED.phone
      OR master_orders.payment_method IS DISTINCT FROM EXCLUDED.payment_method
      OR master_orders.city IS DISTINCT FROM EXCLUDED.city
      OR master_orders.state IS DISTINCT FROM EXCLUDED.state
      OR master_orders.pincode IS DISTINCT FROM EXCLUDED.pincode
      OR master_orders.order_total IS DISTINCT FROM EXCLUDED.order_total
      OR master_orders.shopify_status IS DISTINCT FROM EXCLUDED.shopify_status
      OR master_orders.shopify_financial_status IS DISTINCT FROM EXCLUDED.shopify_financial_status
      OR master_orders.cancelled_at IS DISTINCT FROM EXCLUDED.cancelled_at
      OR master_orders.tracking_link IS DISTINCT FROM EXCLUDED.tracking_link
      OR master_orders.courier_service IS DISTINCT FROM EXCLUDED.courier_service
      OR master_orders.awb IS DISTINCT FROM EXCLUDED.awb
      OR master_orders.current_status IS DISTINCT FROM EXCLUDED.current_status
      OR master_orders.attempt_count IS DISTINCT FROM EXCLUDED.attempt_count
      OR master_orders.dispatch_count IS DISTINCT FROM EXCLUDED.dispatch_count
      OR master_orders.pickup_date IS DISTINCT FROM EXCLUDED.pickup_date
      OR master_orders.delivered_date IS DISTINCT FROM EXCLUDED.delivered_date
      OR master_orders.transit_days IS DISTINCT FROM EXCLUDED.transit_days;

END;
$function$
