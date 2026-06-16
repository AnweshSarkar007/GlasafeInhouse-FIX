drop function if exists public.get_abc_workspace_orders_paginated(
  text, date, date, text, text, text, uuid, text, integer, integer
);

create or replace function public.get_abc_workspace_orders_paginated(
  p_search text default '',
  p_date_from date default null,
  p_date_to date default null,
  p_status text default 'ALL',
  p_remark text default 'ALL',
  p_tag_status text default 'ALL',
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
    upper(trim(coalesce(p_status, 'ALL'))) as status,
    upper(trim(coalesce(p_remark, 'ALL'))) as remark,
    upper(trim(coalesce(p_tag_status, 'ALL'))) as tag_status,
    upper(trim(coalesce(p_current_user_role, ''))) as current_user_role,
    p_current_user_id as current_user_id,
    greatest(coalesce(p_page, 1), 1) as page,
    least(greatest(coalesce(p_page_size, 50), 1), 100) as page_size,
    case when lower(trim(coalesce(p_sort_dir, 'asc'))) = 'desc' then 'desc' else 'asc' end as sort_dir
),
conversion_agg as (
  select
    c.abc_lead_id,
    count(*)::int as conversion_count,
    bool_or(c.tag_missing) as any_tag_missing,
    bool_or(c.order_not_found) as any_order_not_found,
    bool_or(not c.tag_missing and not c.order_not_found) as any_abc_tagged,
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
        'tag_missing', c.tag_missing,
        'order_not_found', c.order_not_found
      )
      order by c.sort_order asc, c.id asc
    ) as conversions,
    case
      when bool_or(c.order_not_found) then 'SHOPIFY_MISMATCH'
      when bool_or(c.tag_missing) then 'TAG_MISSING'
      when bool_or(not c.tag_missing and not c.order_not_found) then 'ABC_TAGGED'
      else null
    end as tag_status
  from public.abc_converted_orders c
  group by c.abc_lead_id
),
lead_rows as (
  select
    l.*,
    coalesce(l.lead_created_at, public.parse_abc_created_at(l.lead_created_at_raw)) as effective_lead_created_at
  from public.abc_leads l
),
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
    coalesce(a.conversion_count, 0) as conversion_count,
    coalesce(a.conversions, '[]'::jsonb) as conversions,
    coalesce(a.any_tag_missing, false) as any_tag_missing,
    coalesce(a.any_order_not_found, false) as any_order_not_found,
    coalesce(a.any_abc_tagged, false) as any_abc_tagged,
    upper(trim(coalesce(l.remark, ''))) = 'CONFIRM' as is_confirm,
    case
      when upper(trim(coalesce(l.remark, ''))) <> 'CONFIRM' then null
      when coalesce(a.conversion_count, 0) = 0 then 'NO_ID'
      when coalesce(a.any_order_not_found, false) then 'SHOPIFY_MISMATCH'
      when coalesce(a.any_tag_missing, false) then 'TAG_MISSING'
      else 'ABC_TAGGED'
    end as tag_status,
    (
      l.remark is not null
      and trim(coalesce(l.remark, '')) <> ''
    ) as is_done,
    exists (
      select 1
      from lead_rows prev
      where prev.id <> l.id
        and (
          (nullif(trim(coalesce(prev.phone_normalized, '')), '') is not null and prev.phone_normalized = l.phone_normalized)
          or (nullif(trim(coalesce(prev.email_normalized, '')), '') is not null and prev.email_normalized = l.email_normalized)
        )
        and coalesce(prev.effective_lead_created_at, prev.imported_at) < coalesce(l.effective_lead_created_at, l.imported_at)
    ) as is_old_abc
  from lead_rows l
  left join conversion_agg a on a.abc_lead_id = l.id
  cross join params p
  where
    (
      p.search = ''
      or coalesce(l.customer_name, '') ilike '%' || p.search || '%'
      or coalesce(l.customer_address, '') ilike '%' || p.search || '%'
      or coalesce(l.abandoned_cart_link, '') ilike '%' || p.search || '%'
      or coalesce(l.phone_number, '') ilike '%' || p.search || '%'
      or coalesce(l.email_id, '') ilike '%' || p.search || '%'
      or coalesce(l.drop_stage, '') ilike '%' || p.search || '%'
      or coalesce(l.draft_order_id, '') ilike '%' || p.search || '%'
      or coalesce(l.remark, '') ilike '%' || p.search || '%'
      or coalesce(l.called_by_name, '') ilike '%' || p.search || '%'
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
    and (
      p.date_from is null
      or l.effective_lead_created_at::date >= p.date_from
    )
    and (
      p.date_to is null
      or l.effective_lead_created_at::date <= p.date_to
    )
    and (
      p.status = 'ALL'
      or (p.status = 'PENDING' and not (l.remark is not null and trim(coalesce(l.remark, '')) <> ''))
      or (p.status = 'DONE' and l.remark is not null and trim(coalesce(l.remark, '')) <> '')
    )
    and (
      p.remark = 'ALL'
      or upper(trim(coalesce(l.remark, ''))) = p.remark
    )
    and (
      p.tag_status = 'ALL'
      or (
        upper(trim(coalesce(l.remark, ''))) = 'CONFIRM'
        and (
          case
            when coalesce(a.conversion_count, 0) = 0 then 'NO_ID'
            when coalesce(a.any_order_not_found, false) then 'SHOPIFY_MISMATCH'
            when coalesce(a.any_tag_missing, false) then 'TAG_MISSING'
            else 'ABC_TAGGED'
          end = p.tag_status
        )
      )
    )
),
base as (
  select t.*
  from team_base t
  cross join params p
  where
    p.current_user_role = 'ADMIN'
    or t.assigned_to_user_id is null
    or t.assigned_to_user_id = p.current_user_id
),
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
    count(*) filter (where upper(trim(coalesce(remark, ''))) = 'CANCEL')::int as cancel_count
  from team_base
),
visible_total as (
  select count(*)::int as total_count
  from base
),
paged as (
  select *
  from base
  order by
    is_done asc,
    case when (select sort_dir from params) = 'asc' then coalesce(lead_created_at, imported_at) end asc nulls last,
    case when (select sort_dir from params) = 'desc' then coalesce(lead_created_at, imported_at) end desc nulls last,
    id asc
  offset (select (page - 1) * page_size from params)
  limit (select page_size from params)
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
        'tag_status', p.tag_status,
        'conversion_count', p.conversion_count,
        'any_tag_missing', p.any_tag_missing,
        'any_order_not_found', p.any_order_not_found,
        'any_abc_tagged', p.any_abc_tagged,
        'assigned_to_me', p.assigned_to_user_id = (select current_user_id from params),
        'conversions', p.conversions
      )
      order by
        p.is_done asc,
        case when (select sort_dir from params) = 'asc' then coalesce(p.lead_created_at, p.imported_at) end asc nulls last,
        case when (select sort_dir from params) = 'desc' then coalesce(p.lead_created_at, p.imported_at) end desc nulls last,
        p.id asc
    )
    from paged p
  ), '[]'::jsonb)
);
$$;

notify pgrst, 'reload schema';
