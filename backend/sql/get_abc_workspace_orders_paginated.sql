do $$
declare r record;
begin
  for r in
    select oid::regprocedure as sig
    from pg_proc
    where proname = 'get_abc_workspace_orders_paginated'
      and pronamespace = 'public'::regnamespace
  loop
    execute 'drop function ' || r.sig::text;
  end loop;
end $$;

-- Core implementation: filters and paginates lead rows first, then builds
-- the expensive conversions jsonb only for the ~50 rows on the page.
create or replace function public.get_abc_workspace_orders_paginated(
  p_search text default '',
  p_date_mode text default 'LEAD',
  p_date_from date default null,
  p_date_to date default null,
  p_status text default 'ALL',
  p_remark text default 'ALL',
  p_worked_by_user_id uuid default null,
  p_worked_by_name text default null,
  p_current_user_id uuid default null,
  p_current_user_role text default null,
  p_page integer default 1,
  p_page_size integer default 50,
  p_sort_dir text default 'asc'
)
returns jsonb
language sql
stable
set search_path to public, extensions, pg_temp
set work_mem to '8MB'
set statement_timeout to '60s'
as $$
with params as (
  select
    trim(coalesce(p_search, '')) as search,
    case when trim(coalesce(p_search, '')) ~ '^#?[0-9]+([[:space:],]+#?[0-9]+)+$'
      then regexp_split_to_array(regexp_replace(trim(coalesce(p_search, '')), '#', '', 'g'), '[[:space:],]+')
      else null
    end as search_order_ids,
    case when upper(trim(coalesce(p_date_mode, 'LEAD'))) = 'WORK' then 'WORK' else 'LEAD' end as date_mode,
    p_date_from as date_from,
    p_date_to as date_to,
    case
      when p_date_from is not null
      then (p_date_from::timestamp at time zone 'Asia/Kolkata')
    end as date_from_ts,
    case
      when p_date_to is not null
      then ((p_date_to + 1)::timestamp at time zone 'Asia/Kolkata')
    end as date_to_exclusive_ts,
    upper(trim(coalesce(p_status, 'ALL'))) as status,
    upper(trim(coalesce(p_remark, 'ALL'))) as remark,
    p_worked_by_user_id as worked_by_user_id,
    upper(trim(coalesce(p_worked_by_name, ''))) as worked_by_name_key,
    nullif(trim(coalesce(p_worked_by_name, '')), '') as worked_by_name,
    upper(trim(coalesce(p_current_user_role, ''))) as current_user_role,
    p_current_user_id as current_user_id,
    greatest(coalesce(p_page, 1), 1) as page,
    least(greatest(coalesce(p_page_size, 50), 1), 100) as page_size,
    case when lower(trim(coalesce(p_sort_dir, 'asc'))) = 'desc' then 'desc' else 'asc' end as sort_dir,
    (
      p_worked_by_user_id is not null
      or nullif(trim(coalesce(p_worked_by_name, '')), '') is not null
    ) as agent_selected
),
-- Effective lead timestamps
lead_rows as (
  select
    l.*,
    coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) as effective_lead_created_at
  from public.abc_leads l
),
-- The retention campaign owns the first 30 hours after a lead is created.
-- Leads with an order in that window are intentionally absent from ABC.
unassigned_older_leads as (
  select l.*
  from lead_rows l
  where l.assigned_to_user_id is null
    and l.effective_lead_created_at is not null
    and l.effective_lead_created_at < now() - interval '30 hours'
),
lead_contact_keys as (
  select id, effective_lead_created_at, 'E:' || lower(trim(email_normalized)) as contact_key
  from unassigned_older_leads
  where nullif(trim(coalesce(email_normalized, '')), '') is not null
  union all
  select id, effective_lead_created_at,
         'P:' || right(regexp_replace(coalesce(phone_normalized, ''), '[^0-9]', '', 'g'), 10) as contact_key
  from unassigned_older_leads
  where nullif(trim(coalesce(phone_normalized, '')), '') is not null
),
shopify_contact_keys as (
  select 'E:' || lower(trim(email)) as contact_key, created_at
  from public.shopify
  where nullif(trim(coalesce(email, '')), '') is not null
  union all
  select 'P:' || right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10), created_at
  from public.shopify
  where nullif(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), '') is not null
  union all
  select 'P:' || right(regexp_replace(coalesce(billing_phone, ''), '[^0-9]', '', 'g'), 10), created_at
  from public.shopify
  where nullif(regexp_replace(coalesce(billing_phone, ''), '[^0-9]', '', 'g'), '') is not null
  union all
  select 'P:' || right(regexp_replace(coalesce(shipping_phone, ''), '[^0-9]', '', 'g'), 10), created_at
  from public.shopify
  where nullif(regexp_replace(coalesce(shipping_phone, ''), '[^0-9]', '', 'g'), '') is not null
),
matched_lead_ids as materialized (
  select distinct lck.id
  from lead_contact_keys lck
  join shopify_contact_keys sck
    on sck.contact_key = lck.contact_key
   and sck.created_at >= lck.effective_lead_created_at
   and sck.created_at <= lck.effective_lead_created_at + interval '30 hours'
),
eligible_leads as materialized (
  select l.*
  from lead_rows l
  where l.assigned_to_user_id is not null
     or (
       l.effective_lead_created_at is not null
       and l.effective_lead_created_at < now() - interval '30 hours'
       and not exists (
         select 1
         from public.abc_retention_matches m
         where m.abc_lead_id = l.id
       )
     )
),
-- Work events from the actions table (SAVE_OUTCOME only)
save_actions as (
  select
    a.abc_lead_id,
    a.actor_user_id,
    upper(trim(coalesce(a.actor_name, ''))) as actor_name_key,
    nullif(trim(coalesce(a.actor_name, '')), '') as actor_name,
    a.worked_at
  from public.abc_lead_actions a
  where a.action_type = 'SAVE_OUTCOME'
),
-- Fallback work events from leads that have no action row yet
lead_save_actions as (
  select
    l.id as abc_lead_id,
    l.called_by_user_id as actor_user_id,
    upper(trim(coalesce(l.called_by_name, ''))) as actor_name_key,
    nullif(trim(coalesce(l.called_by_name, '')), '') as actor_name,
    coalesce(l.called_at, l.updated_at, l.effective_lead_created_at, l.imported_at) as worked_at
  from eligible_leads l
  where nullif(trim(coalesce(l.remark, '')), '') is not null
    and nullif(trim(coalesce(l.called_by_name, '')), '') is not null
    and not exists (
      select 1
      from save_actions a
      where a.abc_lead_id = l.id
    )
),
-- Deduplicated work events
work_events_raw as (
  select abc_lead_id, actor_user_id, actor_name_key, actor_name, worked_at, 'ACTION'::text as event_source
  from save_actions
  union all
  select abc_lead_id, actor_user_id, actor_name_key, actor_name, worked_at, 'LEAD'::text as event_source
  from lead_save_actions
),
work_events as (
  select distinct on (
    abc_lead_id,
    coalesce(actor_user_id::text, ''),
    actor_name_key,
    coalesce(worked_at, 'epoch'::timestamptz)
  )
    abc_lead_id,
    actor_user_id,
    actor_name_key,
    actor_name,
    worked_at
  from work_events_raw
  order by
    abc_lead_id,
    coalesce(actor_user_id::text, ''),
    actor_name_key,
    coalesce(worked_at, 'epoch'::timestamptz),
    case when event_source = 'ACTION' then 1 else 2 end,
    actor_name
),
-- Agent dropdown options (whole-set, cheap — just distinct actors)
agent_options as (
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'value', option_value,
        'label', option_label,
        'userId', actor_user_id,
        'name', option_label
      )
      order by option_label asc
    ),
    '[]'::jsonb
  ) as agent_options
  from (
    select
      option_value,
      actor_user_id,
      min(option_label) as option_label
    from (
      select distinct
        case
          when a.actor_user_id is not null then 'user:' || a.actor_user_id::text
          else 'name:' || a.actor_name_key
        end as option_value,
        a.actor_user_id,
        a.actor_name as option_label
      from save_actions a
      where nullif(trim(coalesce(a.actor_name, '')), '') is not null
      union all
      select distinct
        case
          when l.actor_user_id is not null then 'user:' || l.actor_user_id::text
          else 'name:' || l.actor_name_key
        end as option_value,
        l.actor_user_id,
        l.actor_name as option_label
      from lead_save_actions l
      where nullif(trim(coalesce(l.actor_name, '')), '') is not null
    ) raw_options
    group by option_value, actor_user_id
  ) x
),
-- Work events filtered to the selected agent + date range (for WORK date mode)
filtered_actions as (
  select a.*
  from work_events a
  cross join params p
  where
    not p.agent_selected
    or a.actor_user_id = p.worked_by_user_id
    or (
      a.actor_user_id is null
      and p.worked_by_name_key <> ''
      and a.actor_name_key = p.worked_by_name_key
    )
),
work_actions as (
  select a.*
  from filtered_actions a
  cross join params p
  where
    (p.date_from is null or (a.worked_at at time zone 'Asia/Kolkata')::date >= p.date_from)
    and (p.date_to is null or (a.worked_at at time zone 'Asia/Kolkata')::date <= p.date_to)
),
-- Per-lead work summary (whole-set — needed for display + filter)
work_summary as (
  select
    a.abc_lead_id,
    count(*)::int as total_work_count,
    max(a.worked_at) as last_worked_at,
    coalesce(string_agg(distinct a.actor_name, ', ' order by a.actor_name), '') as worked_by_names
  from work_events a
  group by a.abc_lead_id
),
selected_work_summary as (
  select
    a.abc_lead_id,
    count(*)::int as selected_work_count,
    max(a.worked_at) as selected_last_worked_at
  from work_actions a
  group by a.abc_lead_id
),
-- Repeat-contact detection (whole-set — needed for is_old_abc flag)
contact_history as (
  select
    contact_key,
    min(seen_at) as first_seen_at
  from (
    select 'PHONE:' || l.phone_normalized as contact_key,
           coalesce(l.effective_lead_created_at, l.imported_at) as seen_at
    from lead_rows l
    where nullif(trim(coalesce(l.phone_normalized, '')), '') is not null
    union all
    select 'EMAIL:' || l.email_normalized as contact_key,
           coalesce(l.effective_lead_created_at, l.imported_at) as seen_at
    from lead_rows l
    where nullif(trim(coalesce(l.email_normalized, '')), '') is not null
  ) x
  group by contact_key
),
lead_contact_flags as (
  select
    l.id,
    (
      (
        nullif(trim(coalesce(l.phone_normalized, '')), '') is not null
        and coalesce(ph.first_seen_at, 'infinity'::timestamptz) < coalesce(l.effective_lead_created_at, l.imported_at)
      )
      or
      (
        nullif(trim(coalesce(l.email_normalized, '')), '') is not null
        and coalesce(em.first_seen_at, 'infinity'::timestamptz) < coalesce(l.effective_lead_created_at, l.imported_at)
      )
    ) as is_old_abc
  from lead_rows l
  left join contact_history ph on ph.contact_key = 'PHONE:' || l.phone_normalized
  left join contact_history em on em.contact_key = 'EMAIL:' || l.email_normalized
),
-- Lightweight per-lead conversion summary (counts only, no jsonb yet)
-- Used for team_base filter + summary counts
conversion_counts as (
  select
    c.abc_lead_id,
    count(*)::int as conversion_count,
    bool_or(c.order_not_found) as any_order_not_found,
    bool_or(not c.order_not_found and coalesce(c.tag_missing, false)) as any_tag_missing,
    bool_or(not c.order_not_found and not coalesce(c.tag_missing, false)) as any_abc_tagged
  from public.abc_converted_orders c
  group by c.abc_lead_id
),
-- Full lead rows with computed columns needed for filtering + sorting
team_base as (
  select
    l.id,
    l.lead_key,
    l.effective_lead_created_at as lead_created_at,
    l.lead_created_at_raw,
    l.customer_name,
    l.customer_address,
    l.abandoned_cart_link,
    l.phone_number,
    l.phone_normalized,
    l.email_id,
    l.email_normalized,
    l.drop_stage,
    l.mrp_total,
    l.source_file,
    l.imported_at,
    l.assigned_to_user_id,
    l.assigned_to_name,
    l.assigned_view,
    l.assigned_at,
    l.called_by_name,
    l.called_by_user_id,
    l.called_at,
    l.remark,
    l.notes,
    l.draft_order_id,
    l.updated_at,
    coalesce(cc.conversion_count, 0) as conversion_count,
    coalesce(cc.any_tag_missing, false) as any_tag_missing,
    coalesce(cc.any_order_not_found, false) as any_order_not_found,
    coalesce(cc.any_abc_tagged, false) as any_abc_tagged,
    coalesce(ws.total_work_count, 0) as total_work_count,
    ws.last_worked_at,
    coalesce(ws.worked_by_names, '') as worked_by_names,
    coalesce(sws.selected_work_count, 0) as selected_work_count,
    sws.selected_last_worked_at,
    upper(trim(coalesce(l.remark, ''))) = 'CONFIRM' as is_confirm,
    case
      when upper(trim(coalesce(l.remark, ''))) <> 'CONFIRM' then null
      when coalesce(cc.conversion_count, 0) = 0 then 'NO_ID'
      when coalesce(cc.any_order_not_found, false) then 'SHOPIFY_MISMATCH'
      when coalesce(cc.any_tag_missing, false) then 'TAG_MISSING'
      else 'ABC_TAGGED'
    end as tag_status,
    (nullif(trim(coalesce(l.remark, '')), '') is not null) as is_done,
    coalesce(lcf.is_old_abc, false) as is_old_abc,
    case
      when l.remark is not null and trim(coalesce(l.remark, '')) <> ''
        then coalesce(sws.selected_last_worked_at, ws.last_worked_at, l.updated_at)
      else coalesce(l.effective_lead_created_at, l.imported_at)
    end as row_sort_at
  from eligible_leads l
  left join conversion_counts cc on cc.abc_lead_id = l.id
  left join work_summary ws on ws.abc_lead_id = l.id
  left join selected_work_summary sws on sws.abc_lead_id = l.id
  left join lead_contact_flags lcf on lcf.id = l.id
  cross join params p
  where
    -- Lead date range filter
    (
      p.date_mode <> 'LEAD'
      or (
        (p.date_from_ts is null or l.effective_lead_created_at >= p.date_from_ts)
        and (p.date_to_exclusive_ts is null or l.effective_lead_created_at < p.date_to_exclusive_ts)
      )
    )
    -- Work date mode: only leads that have a matching work event
    and (
      p.date_mode <> 'WORK'
      or exists (
        select 1
        from work_actions a
        where a.abc_lead_id = l.id
      )
    )
    -- Search filter
    and (
      p.search = ''
      or (
        p.search_order_ids is not null
        and (
          regexp_replace(coalesce(l.draft_order_id, ''), '^#', '') = any(p.search_order_ids)
          or exists (
            select 1
            from public.abc_converted_orders c
            where c.abc_lead_id = l.id
              and (
                regexp_replace(coalesce(c.shopify_order_id, ''), '^#', '') = any(p.search_order_ids)
                or regexp_replace(coalesce(c.shopify_order_id_clean, ''), '^#', '') = any(p.search_order_ids)
              )
          )
        )
      )
      or (
        p.search_order_ids is null and (
          coalesce(l.customer_name, '') ilike '%' || p.search || '%'
          or coalesce(l.customer_address, '') ilike '%' || p.search || '%'
          or coalesce(l.abandoned_cart_link, '') ilike '%' || p.search || '%'
          or coalesce(l.phone_number, '') ilike '%' || p.search || '%'
          or coalesce(l.email_id, '') ilike '%' || p.search || '%'
          or coalesce(l.drop_stage, '') ilike '%' || p.search || '%'
          or coalesce(l.draft_order_id, '') ilike '%' || p.search || '%'
          or coalesce(l.remark, '') ilike '%' || p.search || '%'
          or coalesce(ws.worked_by_names, '') ilike '%' || p.search || '%'
          or exists (
            select 1
            from public.abc_converted_orders c
            where c.abc_lead_id = l.id
              and (
                coalesce(c.shopify_order_id, '') ilike '%' || p.search || '%'
                or coalesce(c.shopify_order_id_clean, '') ilike '%' || p.search || '%'
              )
          )
        )
      )
    )
    -- Status filter
    and (
      p.date_mode <> 'LEAD'
      or p.status = 'ALL'
      or (p.status = 'PENDING' and nullif(trim(coalesce(l.remark, '')), '') is null)
      or (p.status = 'DONE' and nullif(trim(coalesce(l.remark, '')), '') is not null)
    )
    -- Remark filter
    and (
      p.remark = 'ALL'
      or upper(trim(coalesce(l.remark, ''))) = p.remark
    )
    -- Agent filter
    and (
      not p.agent_selected
      or (
        nullif(trim(coalesce(l.remark, '')), '') is not null
        and coalesce(sws.selected_work_count, 0) > 0
      )
    )
),
-- Visibility filter (ADMIN sees all; agents see only unassigned or their own)
base as (
  select t.*
  from team_base t
  cross join params p
  where
    p.current_user_role = 'ADMIN'
    or t.assigned_to_user_id is null
    or t.assigned_to_user_id = p.current_user_id
),
-- Summary counts over the full visible set
summary as (
  select
    count(*)::int as team_total_count,
    count(*) filter (where not is_done)::int as pending_count,
    count(*) filter (where is_done)::int as done_count,
    count(*) filter (where tag_status = 'ABC_TAGGED')::int as abc_tagged_count,
    count(*) filter (where tag_status = 'TAG_MISSING')::int as tag_missing_count,
    count(*) filter (where tag_status = 'NO_ID')::int as no_id_count,
    count(*) filter (where tag_status = 'SHOPIFY_MISMATCH')::int as mismatch_count,
    count(*) filter (where is_old_abc)::int as old_abc_count,
    count(*) filter (where upper(trim(coalesce(remark, ''))) like 'CANCEL%')::int as cancel_count
  from team_base
),
visible_total as (
  select count(*)::int as total_count
  from base
),
-- Paginated lead ids only (cheap — no jsonb yet)
paged_ids as (
  select id, is_done, row_sort_at, lead_created_at, imported_at
  from base
  order by
    is_done asc,
    case when (select sort_dir from params) = 'asc' then coalesce(row_sort_at, lead_created_at, imported_at) end asc nulls last,
    case when (select sort_dir from params) = 'desc' then coalesce(row_sort_at, lead_created_at, imported_at) end desc nulls last,
    id asc
  offset (select (page - 1) * page_size from params)
  limit (select page_size from params)
),
-- Full conversions jsonb built only for the paged rows
paged_conversions as (
  select
    c.abc_lead_id,
    count(*)::int as conversion_count,
    bool_or(c.order_not_found) as any_order_not_found,
    bool_or(not c.order_not_found and coalesce(c.tag_missing, false)) as any_tag_missing,
    bool_or(not c.order_not_found and not coalesce(c.tag_missing, false)) as any_abc_tagged,
    case
      when bool_or(c.order_not_found) then 'SHOPIFY_MISMATCH'
      when bool_or(not c.order_not_found and coalesce(c.tag_missing, false)) then 'TAG_MISSING'
      when bool_or(not c.order_not_found and not coalesce(c.tag_missing, false)) then 'ABC_TAGGED'
      else null
    end as tag_status,
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'sort_order', c.sort_order,
        'shopify_order_id', c.shopify_order_id,
        'shopify_order_id_clean', c.shopify_order_id_clean,
        'payment_method', c.payment_method,
        'order_value', c.order_value,
        'matched_shopify_order_name', c.matched_shopify_order_name,
        'matched_shopify_tags', c.matched_shopify_tags,
        'matched_shopify_financial_status', c.matched_shopify_financial_status,
        'matched_shopify_status', c.matched_shopify_status,
        'matched_current_status', c.matched_current_status,
        'matched_cancelled_at', c.matched_cancelled_at,
        'matched_master_order_id_clean', c.matched_master_order_id_clean,
        'tag_missing', (not c.order_not_found and coalesce(c.tag_missing, false)),
        'order_not_found', c.order_not_found
      )
      order by c.sort_order asc, c.id asc
    ) as conversions
  from public.abc_converted_orders c
  -- Join only to rows that are on the current page
  join paged_ids pi on pi.id = c.abc_lead_id
  group by c.abc_lead_id
),
-- Assemble final page rows (base info from team_base + paged conversions)
paged as (
  select
    b.*,
    -- Override conversion columns with full paged_conversions data (includes jsonb)
    coalesce(pc.conversion_count, b.conversion_count) as final_conversion_count,
    coalesce(pc.any_tag_missing, b.any_tag_missing) as final_any_tag_missing,
    coalesce(pc.any_order_not_found, b.any_order_not_found) as final_any_order_not_found,
    coalesce(pc.any_abc_tagged, b.any_abc_tagged) as final_any_abc_tagged,
    coalesce(pc.conversions, '[]'::jsonb) as final_conversions,
    case
      when b.is_confirm then
        case
          when coalesce(pc.conversion_count, b.conversion_count) = 0 then 'NO_ID'
          when coalesce(pc.any_order_not_found, b.any_order_not_found) then 'SHOPIFY_MISMATCH'
          when coalesce(pc.any_tag_missing, b.any_tag_missing) then 'TAG_MISSING'
          else 'ABC_TAGGED'
        end
      else null
    end as final_tag_status
  from base b
  join paged_ids pi on pi.id = b.id
  left join paged_conversions pc on pc.abc_lead_id = b.id
  order by
    b.is_done asc,
    case when (select sort_dir from params) = 'asc' then coalesce(b.row_sort_at, b.lead_created_at, b.imported_at) end asc nulls last,
    case when (select sort_dir from params) = 'desc' then coalesce(b.row_sort_at, b.lead_created_at, b.imported_at) end desc nulls last,
    b.id asc
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'totalMatchingCount', (select team_total_count from summary),
    'totalCount', (select team_total_count from summary),
    'teamTotalCount', (select team_total_count from summary),
    'pendingCount', (select pending_count from summary),
    'doneCount', (select done_count from summary),
    'abcTaggedCount', (select abc_tagged_count from summary),
    'tagMissingCount', (select tag_missing_count from summary),
    'noIdCount', (select no_id_count from summary),
    'mismatchCount', (select mismatch_count from summary),
    'oldAbcCount', (select old_abc_count from summary),
    'cancelCount', (select cancel_count from summary)
  ),
  'agentOptions', (select agent_options from agent_options),
  'totalCount', (select total_count from visible_total),
  'page', (select page from params),
  'pageSize', (select page_size from params),
  'totalPages', case
    when (select page_size from params) > 0
      then ceil((select total_count from visible_total)::numeric / (select page_size from params))::int
    else 0
  end,
  'data', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'lead_key', p.lead_key,
        'lead_created_at', p.lead_created_at,
        'lead_created_at_raw', p.lead_created_at_raw,
        'customer_name', p.customer_name,
        'customer_address', p.customer_address,
        'abandoned_cart_link', p.abandoned_cart_link,
        'phone_number', p.phone_number,
        'email_id', p.email_id,
        'drop_stage', p.drop_stage,
        'mrp_total', p.mrp_total,
        'source_file', p.source_file,
        'imported_at', p.imported_at,
        'assigned_to_user_id', p.assigned_to_user_id,
        'assigned_to_name', p.assigned_to_name,
        'assigned_view', p.assigned_view,
        'assigned_at', p.assigned_at,
        'called_by_name', p.called_by_name,
        'called_by_user_id', p.called_by_user_id,
        'called_at', p.called_at,
        'remark', p.remark,
        'notes', p.notes,
        'draft_order_id', p.draft_order_id,
        'updated_at', p.updated_at,
        'is_done', p.is_done,
        'is_old_abc', p.is_old_abc,
        'tag_status', p.final_tag_status,
        'conversion_count', p.final_conversion_count,
        'any_tag_missing', p.final_any_tag_missing,
        'any_order_not_found', p.final_any_order_not_found,
        'any_abc_tagged', p.final_any_abc_tagged,
        'assigned_to_me', p.assigned_to_user_id = (select current_user_id from params),
        'worked_by_names', p.worked_by_names,
        'last_worked_at', p.last_worked_at,
        'selected_last_worked_at', p.selected_last_worked_at,
        'total_work_count', p.total_work_count,
        'selected_work_count', p.selected_work_count,
        'conversions', p.final_conversions
      )
      order by
        p.is_done asc,
        case when (select sort_dir from params) = 'asc' then coalesce(p.row_sort_at, p.lead_created_at, p.imported_at) end asc nulls last,
        case when (select sort_dir from params) = 'desc' then coalesce(p.row_sort_at, p.lead_created_at, p.imported_at) end desc nulls last,
        p.id asc
    )
    from paged p
  ), '[]'::jsonb)
);
$$;

-- Named-parameter wrapper (preserves the second function signature used by some callers)
create or replace function public.get_abc_workspace_orders_paginated(
  p_current_user_id uuid default null,
  p_current_user_role text default null,
  p_page integer default 1,
  p_page_size integer default 50,
  p_remark text default 'ALL',
  p_search text default '',
  p_sort_dir text default 'asc',
  p_status text default 'ALL',
  p_work_date_from date default null,
  p_work_date_to date default null,
  p_worked_by_name text default null,
  p_worked_by_user_id uuid default null
)
returns jsonb
language sql
stable
set search_path to public, extensions, pg_temp
as $$
  select public.get_abc_workspace_orders_paginated(
    p_search,
    'LEAD',
    coalesce(p_work_date_from, p_work_date_to),
    coalesce(p_work_date_to, p_work_date_from),
    p_status,
    p_remark,
    p_worked_by_user_id,
    p_worked_by_name,
    p_current_user_id,
    p_current_user_role,
    p_page,
    p_page_size,
    p_sort_dir
  );
$$;

notify pgrst, 'reload schema';
