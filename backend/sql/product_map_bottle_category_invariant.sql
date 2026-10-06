-- Keep the live component map canonical: all glass bottle sizes use category 'bottles'.
-- Founder Products also collapses the former 'glass_bottles' label as a compatibility guard.
do $$
declare
  v_legacy_count integer;
  v_550_component_count integer;
begin
  update public.product_map_items
  set category = 'bottles'
  where lower(trim(coalesce(category, ''))) = 'glass_bottles'
    and component_name in (
      'glass_bottles_550_blue',
      'glass_bottles_550_green',
      'glass_bottles_550_grey'
    );

  select count(*) into v_550_component_count
  from public.product_map_items
  where component_name in (
    'glass_bottles_550_blue',
    'glass_bottles_550_green',
    'glass_bottles_550_grey'
  )
    and lower(trim(coalesce(category, ''))) = 'bottles';

  if v_550_component_count <> 6 then
    raise exception 'Expected six mapped 550 ml bottle rows in category bottles, found %', v_550_component_count;
  end if;

  select count(*) into v_legacy_count
  from public.product_map_items
  where lower(trim(coalesce(category, ''))) = 'glass_bottles';

  if v_legacy_count <> 0 then
    raise exception 'Legacy glass_bottles category remains on % product map rows', v_legacy_count;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.product_map_items'::regclass
      and conname = 'product_map_items_no_legacy_glass_bottles_category'
  ) then
    execute format(
      'alter table public.product_map_items add constraint product_map_items_no_legacy_glass_bottles_category check (lower(trim(coalesce(category, %L))) <> %L)',
      '',
      'glass_bottles'
    );
  end if;

  execute format(
    'comment on constraint product_map_items_no_legacy_glass_bottles_category on public.product_map_items is %L',
    'All product map glass bottle sizes use the canonical bottles category; Founder Products retains a legacy read alias for compatibility.'
  );
end;
$$;
