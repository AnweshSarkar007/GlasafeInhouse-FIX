drop function if exists public.agent_tag_from_name(text, text);

create or replace function public.normalize_report_tags(
  p_tags text[]
)
returns text[]
language sql
immutable
as $$
with cleaned as (
  select distinct on (lower(trim(tag)))
    trim(tag) as tag,
    ord
  from unnest(coalesce(p_tags, '{}'::text[])) with ordinality as input(tag, ord)
  where nullif(trim(tag), '') is not null
  order by lower(trim(tag)), ord
),
limited as (
  select tag, ord
  from cleaned
  order by ord
  limit 5
)
select case
  when exists (select 1 from limited) then array_agg(tag order by ord)
  else null
end
from limited;
$$;

create or replace function public.shopify_tag_tokens(
  p_tags text
)
returns text[]
language sql
immutable
as $$
select coalesce(
  array(
    select lower(trim(token))
    from unnest(regexp_split_to_array(coalesce(p_tags, ''), '\s*,\s*')) as t(token)
    where nullif(trim(token), '') is not null
  ),
  '{}'::text[]
);
$$;

create or replace function public.shopify_tags_contains_any(
  p_tags text,
  p_candidates text[]
)
returns boolean
language sql
immutable
as $$
with normalized_candidates as (
  select coalesce(
    array_agg(lower(trim(candidate))),
    '{}'::text[]
  ) as candidates
  from unnest(coalesce(p_candidates, '{}'::text[])) as c(candidate)
  where nullif(trim(candidate), '') is not null
)
select exists (
  select 1
  from unnest(public.shopify_tag_tokens(p_tags)) as t(tag)
  cross join normalized_candidates nc
  where t.tag = any (nc.candidates)
);
$$;
