create or replace function public.parse_talk_time_seconds(p text)
returns integer
language plpgsql
immutable
as $$
declare
  s text;
  parts text[];
  h int; m int; sec int;
  num numeric;
begin
  s := trim(coalesce(p, ''));
  if s = '' then return 0; end if;

  -- HH:MM:SS or H:MM:SS
  if s ~ '^\d+:\d{2}:\d{2}$' then
    parts := string_to_array(s, ':');
    h   := parts[1]::int;
    m   := parts[2]::int;
    sec := parts[3]::int;
    return h * 3600 + m * 60 + sec;
  end if;

  -- MM:SS
  if s ~ '^\d+:\d{2}$' then
    parts := string_to_array(s, ':');
    m   := parts[1]::int;
    sec := parts[2]::int;
    return m * 60 + sec;
  end if;

  -- bare numeric (seconds)
  begin
    num := s::numeric;
    return greatest(0, round(num)::int);
  exception when others then
    return 0;
  end;
end;
$$;

create or replace function public.normalize_agent_name(p text)
returns text
language sql
immutable
as $$
  select nullif(
    trim(
      regexp_replace(
        replace(lower(coalesce(p, '')), '_', ' '),
        '\s+',
        ' ',
        'g'
      )
    ),
    ''
  );
$$;
