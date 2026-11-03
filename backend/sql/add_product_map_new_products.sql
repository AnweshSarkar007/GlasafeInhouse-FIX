-- Add the supplied Glasafe product mappings to public.product_map_items.
-- Apply manually in the configured Glasafe Ops Supabase project.
-- Prices are intentionally NULL until provided; the Creator Execution picker
-- excludes unmapped prices while Founder Products can still report these rows.

begin;

-- Creator Execution must distinguish unknown prices from a real zero price.
alter table public.product_map_items
  alter column db_price drop not null;

do $$
declare
  v_conflicts integer;
  v_price_nullable boolean;
begin
  select bool_or(is_nullable = 'YES') into v_price_nullable
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'product_map_items'
    and column_name = 'db_price';

  if coalesce(v_price_nullable, false) is false then
    raise exception 'product_map_items.db_price must allow NULL for TBD prices; no product rows were added';
  end if;

  with incoming(sku_code, component_sku_code, component_name, quantity, category) as (
    values
      ('GLS-SP-001', 'GLS-SP-001', 'sipster_bottle_1000_grey', 1, 'bottles'),
      ('GLS-HF-001', 'GLS-HF-001', 'hydroflex_bottle_1000_grey', 1, 'bottles'),
      ('GLS-HF-002', 'GLS-HF-002', 'hydroflex_bottle_1000_blue', 1, 'bottles'),
      ('GLS-HF-003', 'GLS-HF-003', 'hydroflex_bottle_1000_green', 1, 'bottles'),
      ('GLS-GM-001', 'GLS-GM-001', 'gratemate_1400_grey', 1, 'jars & containers'),
      ('GLS-AG-001', 'GLS-AG-001', 'air_o_bowl_1150_grey', 1, 'bowls'),
      ('GLS-AB-003', 'GLS-AB-003', 'air_o_bowl_1150_green', 1, 'bowls'),
      ('GLS-TG-001', 'GLS-TG-001', 'tiny_grip_500_blue', 1, 'bottles'),
      ('GLS-TG-002', 'GLS-TG-002', 'tiny_grip_500_green', 1, 'bottles'),
      ('GLS-TG-003', 'GLS-TG-003', 'tiny_grip_500_purple', 1, 'bottles'),
      ('GLS-BG-001', 'GLS-BG-001', 'bento_grip_grey', 1, 'tiffins'),
      ('GLS-SS-001', 'GLS-SS-001', 'snap_n_seal_grey', 1, 'tiffins'),
      ('GLS-SS-002', 'GLS-SS-002', 'snap_n_seal_blue', 1, 'tiffins'),
      ('GLS-SS-003', 'GLS-SS-003', 'snap_n_seal_green', 1, 'tiffins')
  )
  select count(*) into v_conflicts
  from incoming i
  join public.product_map_items existing
    on existing.sku_code = i.sku_code
   and existing.component_sku_code = i.component_sku_code
  where existing.component_name is distinct from i.component_name
     or existing.quantity is distinct from i.quantity
     or existing.category is distinct from i.category;

  if v_conflicts > 0 then
    raise exception 'Found % existing product-map key(s) with conflicting name, quantity, or category; no rows added', v_conflicts;
  end if;
end;
$$;

with incoming(sku_code, component_sku_code, component_name, quantity, category, db_price) as (
  values
    ('GLS-SP-001', 'GLS-SP-001', 'sipster_bottle_1000_grey', 1, 'bottles', null::numeric),
    ('GLS-HF-001', 'GLS-HF-001', 'hydroflex_bottle_1000_grey', 1, 'bottles', null::numeric),
    ('GLS-HF-002', 'GLS-HF-002', 'hydroflex_bottle_1000_blue', 1, 'bottles', null::numeric),
    ('GLS-HF-003', 'GLS-HF-003', 'hydroflex_bottle_1000_green', 1, 'bottles', null::numeric),
    ('GLS-GM-001', 'GLS-GM-001', 'gratemate_1400_grey', 1, 'jars & containers', null::numeric),
    ('GLS-AG-001', 'GLS-AG-001', 'air_o_bowl_1150_grey', 1, 'bowls', null::numeric),
    ('GLS-AB-003', 'GLS-AB-003', 'air_o_bowl_1150_green', 1, 'bowls', null::numeric),
    ('GLS-TG-001', 'GLS-TG-001', 'tiny_grip_500_blue', 1, 'bottles', null::numeric),
    ('GLS-TG-002', 'GLS-TG-002', 'tiny_grip_500_green', 1, 'bottles', null::numeric),
    ('GLS-TG-003', 'GLS-TG-003', 'tiny_grip_500_purple', 1, 'bottles', null::numeric),
    ('GLS-BG-001', 'GLS-BG-001', 'bento_grip_grey', 1, 'tiffins', null::numeric),
    ('GLS-SS-001', 'GLS-SS-001', 'snap_n_seal_grey', 1, 'tiffins', null::numeric),
    ('GLS-SS-002', 'GLS-SS-002', 'snap_n_seal_blue', 1, 'tiffins', null::numeric),
    ('GLS-SS-003', 'GLS-SS-003', 'snap_n_seal_green', 1, 'tiffins', null::numeric)
)
insert into public.product_map_items
  (sku_code, component_sku_code, component_name, quantity, category, db_price)
select sku_code, component_sku_code, component_name, quantity, category, db_price
from incoming i
where not exists (
  select 1
  from public.product_map_items existing
  where existing.sku_code = i.sku_code
    and existing.component_sku_code = i.component_sku_code
);

do $$
declare
  v_missing integer;
begin
  with incoming(sku_code, component_sku_code, component_name, quantity, category) as (
    values
      ('GLS-SP-001', 'GLS-SP-001', 'sipster_bottle_1000_grey', 1, 'bottles'),
      ('GLS-HF-001', 'GLS-HF-001', 'hydroflex_bottle_1000_grey', 1, 'bottles'),
      ('GLS-HF-002', 'GLS-HF-002', 'hydroflex_bottle_1000_blue', 1, 'bottles'),
      ('GLS-HF-003', 'GLS-HF-003', 'hydroflex_bottle_1000_green', 1, 'bottles'),
      ('GLS-GM-001', 'GLS-GM-001', 'gratemate_1400_grey', 1, 'jars & containers'),
      ('GLS-AG-001', 'GLS-AG-001', 'air_o_bowl_1150_grey', 1, 'bowls'),
      ('GLS-AB-003', 'GLS-AB-003', 'air_o_bowl_1150_green', 1, 'bowls'),
      ('GLS-TG-001', 'GLS-TG-001', 'tiny_grip_500_blue', 1, 'bottles'),
      ('GLS-TG-002', 'GLS-TG-002', 'tiny_grip_500_green', 1, 'bottles'),
      ('GLS-TG-003', 'GLS-TG-003', 'tiny_grip_500_purple', 1, 'bottles'),
      ('GLS-BG-001', 'GLS-BG-001', 'bento_grip_grey', 1, 'tiffins'),
      ('GLS-SS-001', 'GLS-SS-001', 'snap_n_seal_grey', 1, 'tiffins'),
      ('GLS-SS-002', 'GLS-SS-002', 'snap_n_seal_blue', 1, 'tiffins'),
      ('GLS-SS-003', 'GLS-SS-003', 'snap_n_seal_green', 1, 'tiffins')
  )
  select count(*) into v_missing
  from incoming i
  left join public.product_map_items existing
    on existing.sku_code = i.sku_code
   and existing.component_sku_code = i.component_sku_code
   and existing.component_name = i.component_name
   and existing.quantity = i.quantity
   and existing.category = i.category
  where existing.sku_code is null;

  if v_missing > 0 then
    raise exception 'Product-map postflight failed: % of 14 requested mappings are missing', v_missing;
  end if;
end;
$$;

commit;
