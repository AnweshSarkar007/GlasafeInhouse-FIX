CREATE OR REPLACE FUNCTION public.update_order_journey_logs(
  p_order_ids text[] default null
)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_event_date date :=
    (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date;

  v_now timestamptz := CURRENT_TIMESTAMP;
  v_event_start timestamp without time zone :=
    ((((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC');
  v_event_end timestamp without time zone :=
    (((((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'UTC');
BEGIN

  /* =========================================================
     PART 1: COURIER JOURNEY EVENTS + AUTOMATIC TRANSITION TAGS
     ========================================================= */

  WITH base AS (
    SELECT
      m.order_id_clean,
      v_event_date AS event_date,

      m.payment_method,
      m.order_total AS order_value,

      m.courier_service,
      m.awb,

      m.current_status AS event_status,

      CASE
        WHEN UPPER(TRIM(m.current_status)) IN (
          'REACHED BACK AT_SELLER_CITY',
          'UNTRACEABLE',
          'DAMAGED'
        )
        THEN 'RTO'

        WHEN m.current_status ILIKE '%RTO%'
          OR m.current_status ILIKE '%RETURN%'
          OR m.current_status ILIKE '%RETURNED_TO_ORIGIN%'
          OR m.current_status ILIKE '%RETURNING_TO_ORIGIN%'
          OR m.current_status ILIKE '%LOST%'
        THEN 'RTO'

        WHEN m.current_status ILIKE '%NDR%'
          OR m.current_status ILIKE '%UNDELIVERED%'
        THEN 'NDR'

        WHEN m.current_status ILIKE '%OUT_FOR_DELIVERY%'
          OR m.current_status ILIKE '%OUT FOR DELIVERY%'
          OR UPPER(TRIM(m.current_status)) = 'OFD'
        THEN 'OFD'

        WHEN UPPER(TRIM(m.current_status)) = 'DELIVERED'
        THEN 'DELIVERED'

        WHEN UPPER(TRIM(m.current_status)) = 'FULFILLED'
        THEN 'FULFILLED'

        WHEN UPPER(TRIM(m.current_status)) = 'NEW ORDER'
        THEN 'NEW_ORDER'

        WHEN UPPER(TRIM(m.current_status)) IN (
          'READY_FOR_PICKUP',
          'READY FOR PICKUP',
          'READY_TO_SHIP',
          'READY TO SHIP',
          'IN TRANSIT',
          'IN_TRANSIT',
          'SHIPPED',
          'PICKUP SCHEDULED',
          'REACHED DESTINATION HUB'
        )
        THEN 'IN_TRANSIT'

        WHEN UPPER(TRIM(m.current_status)) IN (
          'PICKUP ERROR',
          'PICKUP EXCEPTION'
        )
        THEN 'PICKUP_ISSUE'

        ELSE 'OTHER'
      END AS event_type,

      COALESCE(
        CASE
          WHEN m.courier_service IN ('DELHIVERY', 'SHADOWFAX')
          THEN COALESCE(m.attempt_count, d.attempt_count)
          ELSE NULL
        END,

        CASE
          WHEN m.current_status ~* 'NDR\s*-\s*[0-9]+'
          THEN substring(
            m.current_status
            FROM 'NDR\s*-\s*([0-9]+)'
          )::int

          WHEN m.current_status ~* 'UNDELIVERED-([0-9]+)(ST|ND|RD|TH)? ATTEMPT'
          THEN substring(
            m.current_status
            FROM 'UNDELIVERED-([0-9]+)'
          )::int

          ELSE NULL
        END
      ) AS ndr_attempt_count,

      CASE
        WHEN m.courier_service = 'DELHIVERY'
        THEN COALESCE(m.dispatch_count, 0)
        ELSE 0
      END AS dispatch_count,

      m.pickup_date,
      m.delivered_date,
      m.transit_days

    FROM master_orders m

    LEFT JOIN delhivery d
      ON m.order_id_clean = d.reference_no

    WHERE m.order_id_clean IS NOT NULL
      AND m.current_status IS NOT NULL
      AND (p_order_ids IS NULL OR m.order_id_clean = ANY (p_order_ids))
  ),

  enriched AS (
    SELECT
      b.*,
      matched_action.action_id AS source_action_id,
      matched_action.created_at AS matched_action_at,

      prev.event_type AS previous_event_type,
      prev.event_status AS previous_status,

      CASE
        WHEN b.event_type = 'NDR'
          AND b.ndr_attempt_count >= 2
        THEN true

        WHEN prev.event_type = 'OFD'
          AND b.event_type = 'NDR'
        THEN true

        WHEN prev.event_type = 'NDR'
          AND b.event_type = 'RTO'
        THEN true

        WHEN prev.event_type = 'OFD'
          AND b.event_type NOT IN ('DELIVERED', 'OFD')
        THEN true

        ELSE false
      END AS is_warning,

      CASE
        WHEN b.event_type = 'NDR'
          AND b.ndr_attempt_count >= 4
        THEN 'Critical: NDR attempt 4 or more'

        WHEN b.event_type = 'NDR'
          AND b.ndr_attempt_count = 3
        THEN 'High warning: NDR attempt 3'

        WHEN b.event_type = 'NDR'
          AND b.ndr_attempt_count = 2
        THEN 'Warning: NDR attempt 2'

        WHEN prev.event_type = 'OFD'
          AND b.event_type = 'NDR'
        THEN 'OFD failed and moved to NDR'

        WHEN prev.event_type = 'NDR'
          AND b.event_type = 'RTO'
        THEN 'NDR failed and moved to RTO'

        WHEN prev.event_type = 'OFD'
          AND b.event_type = 'RTO'
        THEN 'OFD failed and moved to RTO'

        WHEN prev.event_type = 'OFD'
          AND b.event_type NOT IN ('DELIVERED', 'OFD')
        THEN 'OFD did not convert to delivered'

        ELSE NULL
      END AS warning_reason,

      CASE
        WHEN prev.event_type = 'NDR'
          AND b.event_type = 'DELIVERED'
        THEN true

        WHEN prev.event_type = 'OFD'
          AND b.event_type = 'DELIVERED'
        THEN true

        ELSE false
      END AS is_resolved,

      CASE
        WHEN prev.event_type = 'NDR'
          AND b.event_type = 'DELIVERED'
        THEN 'NDR_TO_DELIVERED'

        WHEN prev.event_type = 'OFD'
          AND b.event_type = 'DELIVERED'
        THEN 'OFD_TO_DELIVERED'

        ELSE NULL
      END AS resolved_type,

      CASE
        WHEN prev.event_type = 'NDR'
          AND b.event_type = 'DELIVERED'
        THEN 'NDR_TO_DELIVERED'

        WHEN prev.event_type = 'NDR'
          AND b.event_type = 'RTO'
        THEN 'NDR_TO_RTO'

        WHEN prev.event_type = 'OFD'
          AND b.event_type = 'DELIVERED'
        THEN 'OFD_TO_DELIVERED'

        WHEN prev.event_type = 'OFD'
          AND b.event_type = 'RTO'
        THEN 'OFD_TO_RTO'

        ELSE NULL
      END AS transition_code

    FROM base b

    LEFT JOIN LATERAL (
      SELECT
        ol.action_id,
        ol.created_at
      FROM public.order_logs ol
      WHERE ol.order_id_clean = b.order_id_clean
        AND ol.created_at >= v_event_start
        AND ol.created_at < v_event_end
      ORDER BY
        CASE
          WHEN NULLIF(UPPER(TRIM(ol.queue_type)), '') = NULLIF(UPPER(TRIM(b.event_type)), '')
          THEN 0
          WHEN ol.queue_type IS NULL OR TRIM(ol.queue_type) = ''
          THEN 1
          ELSE 2
        END,
        ol.created_at DESC,
        ol.id DESC
      LIMIT 1
    ) matched_action ON true

    LEFT JOIN LATERAL (
      SELECT
        oj.event_type,
        oj.event_status
      FROM order_journey_logs oj
      WHERE oj.order_id_clean = b.order_id_clean

        -- Manual RTO events must not replace the previous courier event.
        AND oj.event_type NOT IN (
          'RTO_MANUAL_DISPATCH',
          'RTO_NEW_ORDER_CREATED'
        )

        AND (
          oj.event_date < v_event_date
          OR (
            oj.event_date = v_event_date
            AND oj.event_type <> b.event_type
          )
        )

      ORDER BY
        oj.event_date DESC,
        oj.created_at DESC

      LIMIT 1
    ) prev ON true
  ),

  tagged AS (
    SELECT
      enriched.*,

      CASE
        WHEN enriched.transition_code IS NOT NULL
        THEN 'SYSTEM'
        ELSE NULL
      END AS transition_source,

      CASE
        WHEN enriched.matched_action_at IS NOT NULL
        THEN enriched.matched_action_at

        WHEN enriched.transition_code IS NOT NULL
        THEN v_now

        ELSE NULL
      END AS transition_at

    FROM enriched
  )

  INSERT INTO order_journey_logs (
    order_id_clean,
    event_date,
    payment_method,
    order_value,
    courier_service,
    awb,
    event_type,
    event_status,
    ndr_attempt_count,
    pickup_date,
    delivered_date,
    transit_days,
    previous_event_type,
    previous_status,
    is_warning,
    warning_reason,
    is_resolved,
    resolved_type,
    transition_code,
    source_action_id,
    transition_source,
    transition_at,
    created_at
  )

  SELECT
    order_id_clean,
    event_date,
    payment_method,
    order_value,
    courier_service,
    awb,
    event_type,
    event_status,
    ndr_attempt_count,
    pickup_date,
    delivered_date,
    transit_days,
    previous_event_type,
    previous_status,
    is_warning,
    warning_reason,
    is_resolved,
    resolved_type,
    transition_code,
    source_action_id,
    transition_source,
    transition_at,
    v_now
  FROM tagged

  ON CONFLICT (order_id_clean, event_date, event_type)
  DO UPDATE SET
    payment_method = EXCLUDED.payment_method,
    order_value = EXCLUDED.order_value,
    courier_service = EXCLUDED.courier_service,
    awb = EXCLUDED.awb,
    event_status = EXCLUDED.event_status,
    ndr_attempt_count = EXCLUDED.ndr_attempt_count,
    pickup_date = EXCLUDED.pickup_date,
    delivered_date = EXCLUDED.delivered_date,
    transit_days = EXCLUDED.transit_days,
    previous_event_type = EXCLUDED.previous_event_type,
    previous_status = EXCLUDED.previous_status,
    is_warning = EXCLUDED.is_warning,
    warning_reason = EXCLUDED.warning_reason,
    is_resolved = EXCLUDED.is_resolved,
    resolved_type = EXCLUDED.resolved_type,
    source_action_id = COALESCE(
      order_journey_logs.source_action_id,
      EXCLUDED.source_action_id
    ),

    transition_code = COALESCE(
      EXCLUDED.transition_code,
      order_journey_logs.transition_code
    ),

    transition_source = COALESCE(
      EXCLUDED.transition_source,
      order_journey_logs.transition_source
    ),

    transition_at = COALESCE(
      order_journey_logs.transition_at,
      EXCLUDED.transition_at
    ),

    created_at = v_now;


  /* =========================================================
     PART 2: MANUAL RTO ACTION TRANSITION TAGS

     This section intentionally creates its own manual_base CTE.
     It does not try to reuse the earlier base CTE.
     ========================================================= */

  WITH manual_base AS (
    SELECT
      m.order_id_clean,
      v_event_date AS event_date,

      m.payment_method,
      m.order_total AS order_value,

      m.courier_service,
      m.awb,

      m.current_status AS current_order_status,

      m.pickup_date,
      m.delivered_date,
      m.transit_days,

      m.ops_updated_at,
      m.cs_updated_at,

      NULLIF(
        UPPER(TRIM(COALESCE(m.ops_remarks, ''))),
        ''
      ) AS ops_decision,

      NULLIF(
        UPPER(TRIM(COALESCE(m.cs_remarks, ''))),
        ''
      ) AS cs_decision,

      NULLIF(
        TRIM(COALESCE(m.rto_awb, '')),
        ''
      ) AS clean_rto_awb

    FROM master_orders m

    WHERE m.order_id_clean IS NOT NULL
      AND m.current_status IS NOT NULL
      AND (p_order_ids IS NULL OR m.order_id_clean = ANY (p_order_ids))

      AND (
        UPPER(TRIM(m.current_status)) IN (
          'REACHED BACK AT_SELLER_CITY',
          'UNTRACEABLE',
          'DAMAGED'
        )

        OR m.current_status ILIKE '%RTO%'
        OR m.current_status ILIKE '%RETURN%'
        OR m.current_status ILIKE '%RETURNED_TO_ORIGIN%'
        OR m.current_status ILIKE '%RETURNING_TO_ORIGIN%'
        OR m.current_status ILIKE '%LOST%'
      )
  ),

  manual_decision AS (
    SELECT
      mb.*,

      CASE
        WHEN mb.ops_decision IS NULL
        THEN mb.cs_decision

        WHEN mb.cs_decision IS NULL
        THEN mb.ops_decision

        WHEN COALESCE(
          mb.ops_updated_at,
          '1970-01-01'::timestamptz
        ) >= COALESCE(
          mb.cs_updated_at,
          '1970-01-01'::timestamptz
        )
        THEN mb.ops_decision

        ELSE mb.cs_decision
      END AS latest_decision,

      CASE
        WHEN mb.ops_decision IS NULL
          AND mb.cs_decision IS NOT NULL
        THEN 'CS'

        WHEN mb.cs_decision IS NULL
          AND mb.ops_decision IS NOT NULL
        THEN 'OPS'

        WHEN COALESCE(
          mb.ops_updated_at,
          '1970-01-01'::timestamptz
        ) >= COALESCE(
          mb.cs_updated_at,
          '1970-01-01'::timestamptz
        )
        THEN 'OPS'

        ELSE 'CS'
      END AS latest_source

    FROM manual_base mb
  ),

  manual_tagged AS (
    SELECT
      md.*,
      matched_action.action_id AS source_action_id,
      matched_action.created_at AS matched_action_at,

      CASE
        WHEN md.latest_decision = 'NEW ORDER CREATED'
        THEN 'RTO_TO_NEW_ORDER_CREATED'

        WHEN md.latest_decision = 'MANUALLY DISPATCHED'
          AND md.clean_rto_awb IS NOT NULL
        THEN 'RTO_TO_MANUAL_DISPATCH'

        ELSE NULL
      END AS manual_transition_code,

      CASE
        WHEN md.latest_decision = 'NEW ORDER CREATED'
        THEN 'RTO_NEW_ORDER_CREATED'

        WHEN md.latest_decision = 'MANUALLY DISPATCHED'
          AND md.clean_rto_awb IS NOT NULL
        THEN 'RTO_MANUAL_DISPATCH'

        ELSE NULL
      END AS manual_event_type

    FROM manual_decision md

    LEFT JOIN LATERAL (
      SELECT
        ol.action_id,
        ol.created_at
      FROM public.order_logs ol
      WHERE ol.order_id_clean = md.order_id_clean
        AND ol.created_at >= v_event_start
        AND ol.created_at < v_event_end
      ORDER BY
        CASE
          WHEN NULLIF(UPPER(TRIM(ol.queue_type)), '') = 'RTO'
          THEN 0
          WHEN ol.queue_type IS NULL OR TRIM(ol.queue_type) = ''
          THEN 1
          ELSE 2
        END,
        ol.created_at DESC,
        ol.id DESC
      LIMIT 1
    ) matched_action ON true
  )

  INSERT INTO order_journey_logs (
    order_id_clean,
    event_date,
    payment_method,
    order_value,
    courier_service,
    awb,
    event_type,
    event_status,
    ndr_attempt_count,
    pickup_date,
    delivered_date,
    transit_days,
    previous_event_type,
    previous_status,
    is_warning,
    warning_reason,
    is_resolved,
    resolved_type,
    transition_code,
    source_action_id,
    transition_source,
    transition_at,
    created_at
  )

  SELECT
    order_id_clean,
    event_date,
    payment_method,
    order_value,
    courier_service,

    COALESCE(
      clean_rto_awb,
      awb
    ) AS awb,

    manual_event_type AS event_type,
    latest_decision AS event_status,

    NULL AS ndr_attempt_count,

    pickup_date,
    delivered_date,
    transit_days,

    'RTO' AS previous_event_type,
    current_order_status AS previous_status,

    false AS is_warning,
    NULL AS warning_reason,

    true AS is_resolved,
    NULL AS resolved_type,

    manual_transition_code AS transition_code,
    source_action_id,
    latest_source AS transition_source,

    COALESCE(matched_action_at, v_now) AS transition_at,
    v_now AS created_at

  FROM manual_tagged

  WHERE manual_transition_code IS NOT NULL
    AND manual_event_type IS NOT NULL

  ON CONFLICT (order_id_clean, event_date, event_type)
  DO UPDATE SET
    payment_method = EXCLUDED.payment_method,
    order_value = EXCLUDED.order_value,
    courier_service = EXCLUDED.courier_service,
    awb = EXCLUDED.awb,
    event_status = EXCLUDED.event_status,
    pickup_date = EXCLUDED.pickup_date,
    delivered_date = EXCLUDED.delivered_date,
    transit_days = EXCLUDED.transit_days,
    previous_event_type = EXCLUDED.previous_event_type,
    previous_status = EXCLUDED.previous_status,
    is_warning = EXCLUDED.is_warning,
    warning_reason = EXCLUDED.warning_reason,
    is_resolved = EXCLUDED.is_resolved,
    resolved_type = EXCLUDED.resolved_type,
    transition_code = EXCLUDED.transition_code,
    source_action_id = COALESCE(
      order_journey_logs.source_action_id,
      EXCLUDED.source_action_id
    ),
    transition_source = EXCLUDED.transition_source,

    transition_at = COALESCE(
      order_journey_logs.transition_at,
      EXCLUDED.transition_at
    ),

    created_at = v_now;

END;
$function$;

REVOKE ALL ON FUNCTION public.update_order_journey_logs(text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_order_journey_logs(text[]) TO service_role;
