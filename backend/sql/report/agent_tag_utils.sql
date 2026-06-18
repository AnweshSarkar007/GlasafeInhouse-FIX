create or replace function public.agent_tag_from_name(
  p_prefix text,
  p_full_name text
)
returns text
language sql
immutable
as $$
with parts as (
  select array_remove(
    regexp_split_to_array(trim(coalesce(p_full_name, '')), '\s+'),
    ''
  ) as tokens
)
select case
  when coalesce(array_length(tokens, 1), 0) = 0 then null
  when array_length(tokens, 1) = 1 then
    trim(coalesce(p_prefix, '')) || initcap(tokens[1])
  else
    trim(coalesce(p_prefix, '')) ||
    initcap(tokens[1]) ||
    upper(left(tokens[2], 1))
end
from parts;
$$;
