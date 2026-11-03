-- Apply manually in the Supabase SQL editor only after reviewing the target
-- project. This one-time script creates TWO tables and five small RPCs;
-- it is not run by the app.
-- Do not use CREATE TABLE IF NOT EXISTS: an existing table with the same name
-- but different columns must fail visibly, not silently pass as compatible.
-- Requires the existing public.employee_users(id) UUID primary key.
-- The app must validate/normalize usernames, prices and inputs before writes.
-- No browser role is granted access; the existing Express service-role gateway
-- must authorize users before querying these tables.

begin;

create table public.influencers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  instagram_profile_url text,
  instagram_username text not null check (length(btrim(instagram_username)) between 1 and 30),
  contact_number text,
  email text,
  manager_contact_number text,
  manager_email text,
  city text,
  content_categories text[] not null default '{}',
  content_language text,
  previously_worked boolean not null,
  assigned_team_member_id uuid references public.employee_users(id),
  followers_count bigint not null check (followers_count >= 0),
  highest_reel_views bigint check (highest_reel_views >= 0),
  audience_location text,
  total_amount_spent numeric(12,2) check (total_amount_spent >= 0),
  ads_running_currently integer check (ads_running_currently >= 0),
  creator_team text not null default 'SOCIAL' check (creator_team in ('SOCIAL', 'MARKETING')),
  quotation_status text check (quotation_status in ('accepted', 'negotiating', 'declined')),
  quotation_status_updated_at timestamptz,
  active_ad_link text,
  active_domain text,
  active_language text,
  active_time text,
  created_at timestamptz not null default now()
);

-- Repeat campaigns for the same creator are allowed; application history
-- groups records by this normalized username.
create index influencers_username_lookup_idx
  on public.influencers (lower(btrim(instagram_username)));

create table public.influencer_followups (
  id uuid primary key default gen_random_uuid(),
  influencer_id uuid not null references public.influencers(id),
  topic_discussed text not null check (length(btrim(topic_discussed)) > 0),
  quoted_price numeric(12,2) check (quoted_price >= 0),
  founder_price numeric(12,2) check (founder_price >= 0),
  price_history jsonb not null default '[]'::jsonb check (jsonb_typeof(price_history) = 'array'),
  final_price numeric(12,2) check (final_price >= 0),
  finalized_at timestamptz,
  discussion_notes text,
  contacted_at timestamptz,
  next_followup_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  created_at timestamptz not null default now()
);

create index influencer_followups_profile_history_idx
  on public.influencer_followups (influencer_id, created_at desc, id);
create index influencer_followups_pending_due_idx
  on public.influencer_followups (next_followup_at)
  where status = 'pending' and next_followup_at is not null;

-- No direct browser access. Supabase service_role bypasses RLS, so every
-- application route using it must check the logged-in employee explicitly.
alter table public.influencers enable row level security;
alter table public.influencer_followups enable row level security;
revoke all on table public.influencers, public.influencer_followups
  from public, anon, authenticated, service_role;
grant select, insert, update on table public.influencers, public.influencer_followups
  to service_role;

-- Supabase/PostgREST invokes this through the service-role backend only. A
-- creator and optional initial discussion commit together or roll back together.
create function public.create_influencer_with_followup(
  p_profile jsonb,
  p_followup jsonb default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved_profile public.influencers%rowtype;
  saved_followup public.influencer_followups%rowtype;
begin
  insert into public.influencers (
    name, instagram_profile_url, instagram_username, contact_number, email,
    manager_contact_number, manager_email, city,
    content_categories, content_language, previously_worked, assigned_team_member_id,
    followers_count, highest_reel_views, audience_location, creator_team,
    total_amount_spent, ads_running_currently
  ) values (
    p_profile->>'name', p_profile->>'instagram_profile_url', p_profile->>'instagram_username',
    p_profile->>'contact_number', p_profile->>'email',
    p_profile->>'manager_contact_number', p_profile->>'manager_email', p_profile->>'city',
    array(select pg_catalog.jsonb_array_elements_text(coalesce(p_profile->'content_categories', '[]'::jsonb))),
    p_profile->>'content_language', (p_profile->>'previously_worked')::boolean,
    (p_profile->>'assigned_team_member_id')::uuid, (p_profile->>'followers_count')::bigint,
    (p_profile->>'highest_reel_views')::bigint,
    p_profile->>'audience_location', coalesce(p_profile->>'creator_team', 'SOCIAL'),
    (p_profile->>'total_amount_spent')::numeric,
    (p_profile->>'ads_running_currently')::integer
  ) returning * into saved_profile;

  if p_followup is not null and p_followup <> 'null'::jsonb then
    insert into public.influencer_followups (
      influencer_id, topic_discussed, quoted_price, price_history, discussion_notes,
      contacted_at, next_followup_at, status
    ) values (
      saved_profile.id, p_followup->>'topic_discussed', (p_followup->>'quoted_price')::numeric,
      case when p_followup->>'quoted_price' is null then '[]'::jsonb else pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'party', 'Creator',
        'amount', p_followup->>'quoted_price',
        'at', coalesce((p_followup->>'contacted_at')::timestamptz, now())
      )) end,
      p_followup->>'discussion_notes', (p_followup->>'contacted_at')::timestamptz,
      (p_followup->>'next_followup_at')::timestamptz, coalesce(p_followup->>'status', 'pending')
    ) returning * into saved_followup;
  end if;

  return pg_catalog.jsonb_build_object(
    'profile', pg_catalog.to_jsonb(saved_profile) || pg_catalog.jsonb_build_object(
      'followers_count', saved_profile.followers_count::text,
      'highest_reel_views', saved_profile.highest_reel_views::text,
      'total_amount_spent', saved_profile.total_amount_spent::text
    ),
    'followup', case when saved_followup.id is null then null else
      pg_catalog.to_jsonb(saved_followup) || pg_catalog.jsonb_build_object('quoted_price', saved_followup.quoted_price::text) end
  );
end;
$$;

revoke all on function public.create_influencer_with_followup(jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_influencer_with_followup(jsonb, jsonb)
  to service_role;

-- Return BIGINT and NUMERIC values as strings, so JSON parsing in JavaScript
-- cannot silently round large follower counts or quoted prices.
create function public.list_influencers_page(p_offset integer, p_limit integer)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  with profiles as (
    select * from public.influencers
    order by created_at desc, id desc
    offset p_offset limit p_limit
  )
  select pg_catalog.jsonb_build_object(
    'data', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(i) || pg_catalog.jsonb_build_object(
          'followers_count', i.followers_count::text,
          'highest_reel_views', i.highest_reel_views::text,
          'total_amount_spent', i.total_amount_spent::text
        ) order by i.created_at desc, i.id desc
      ) from profiles i
    ), '[]'::jsonb),
    'total', (select count(*) from public.influencers),
    'hasMore', p_offset + (select count(*) from profiles) < (select count(*) from public.influencers)
  );
$$;

create function public.list_influencers_page_by_team(p_offset integer, p_limit integer, p_team text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  with profiles as (
    select * from public.influencers
    where creator_team = p_team
    order by created_at desc, id desc
    offset p_offset limit p_limit
  )
  select pg_catalog.jsonb_build_object(
    'data', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(i) || pg_catalog.jsonb_build_object(
          'followers_count', i.followers_count::text,
          'highest_reel_views', i.highest_reel_views::text,
          'total_amount_spent', i.total_amount_spent::text
        ) order by i.created_at desc, i.id desc
      ) from profiles i
    ), '[]'::jsonb),
    'total', (select count(*) from public.influencers where creator_team = p_team),
    'hasMore', p_offset + (select count(*) from profiles) <
      (select count(*) from public.influencers where creator_team = p_team)
  );
$$;

-- The founder cards cover every creator, including profiles beyond the first
-- list page. NULL means at least one creator has not had this metric entered.
create function public.get_influencer_metrics()
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'total_creators', count(*)::text,
    'total_amount_spent', case when count(*) = count(total_amount_spent)
      then coalesce(sum(total_amount_spent), 0)::text else null end,
    'ads_running_currently', case when count(*) = count(ads_running_currently)
      then coalesce(sum(ads_running_currently), 0)::text else null end
  ) from public.influencers;
$$;

create function public.list_influencer_followups_page(p_influencer_id uuid, p_offset integer, p_limit integer)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  with entries as (
    select * from public.influencer_followups
    where influencer_id = p_influencer_id
    order by created_at desc, id desc
    offset p_offset limit p_limit
  )
  select pg_catalog.jsonb_build_object(
    'data', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(f) || pg_catalog.jsonb_build_object('quoted_price', f.quoted_price::text)
        order by f.created_at desc, f.id desc
      ) from entries f
    ), '[]'::jsonb),
    'total', (select count(*) from public.influencer_followups where influencer_id = p_influencer_id),
    'hasMore', p_offset + (select count(*) from entries) <
      (select count(*) from public.influencer_followups where influencer_id = p_influencer_id)
  );
$$;

revoke all on function public.list_influencers_page(integer, integer),
  public.list_influencers_page_by_team(integer, integer, text),
  public.list_influencer_followups_page(uuid, integer, integer),
  public.get_influencer_metrics()
  from public, anon, authenticated;
grant execute on function public.list_influencers_page(integer, integer),
  public.list_influencers_page_by_team(integer, integer, text),
  public.list_influencer_followups_page(uuid, integer, integer),
  public.get_influencer_metrics()
  to service_role;

commit;
