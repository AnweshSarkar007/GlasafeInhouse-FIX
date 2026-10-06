-- Keep 550 ml and 750 ml bottle component names explicit and size-specific.
-- These names flow into Founder Products and cached monthly SKU summaries.
do $$
declare
  v_mismatch_count integer;
begin
  update public.product_map_items
  set component_name = case component_sku_code
    when 'GLS-CG-001' then 'glass_bottles_750_grey'
    when 'GLS-CG-002' then 'glass_bottles_750_blue'
    when 'GLS-CG-003' then 'glass_bottles_750_green'
  end
  where component_sku_code in ('GLS-CG-001', 'GLS-CG-002', 'GLS-CG-003')
    and component_name is distinct from case component_sku_code
      when 'GLS-CG-001' then 'glass_bottles_750_grey'
      when 'GLS-CG-002' then 'glass_bottles_750_blue'
      when 'GLS-CG-003' then 'glass_bottles_750_green'
    end;

  select count(*) into v_mismatch_count
  from public.product_map_items
  where component_sku_code in (
    'GLS-CG-001', 'GLS-CG-002', 'GLS-CG-003',
    'GLS-CG-201', 'GLS-CG-202', 'GLS-CG-203'
  )
    and component_name is distinct from case component_sku_code
      when 'GLS-CG-001' then 'glass_bottles_750_grey'
      when 'GLS-CG-002' then 'glass_bottles_750_blue'
      when 'GLS-CG-003' then 'glass_bottles_750_green'
      when 'GLS-CG-201' then 'glass_bottles_550_grey'
      when 'GLS-CG-202' then 'glass_bottles_550_blue'
      when 'GLS-CG-203' then 'glass_bottles_550_green'
    end;

  if v_mismatch_count <> 0 then
    raise exception 'Bottle component-name audit found % mismatched rows', v_mismatch_count;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.product_map_items'::regclass
      and conname = 'product_map_bottle_component_name_chk'
  ) then
    alter table public.product_map_items
      add constraint product_map_bottle_component_name_chk check (
        case component_sku_code
          when 'GLS-CG-001' then component_name is not distinct from 'glass_bottles_750_grey'
          when 'GLS-CG-002' then component_name is not distinct from 'glass_bottles_750_blue'
          when 'GLS-CG-003' then component_name is not distinct from 'glass_bottles_750_green'
          when 'GLS-CG-201' then component_name is not distinct from 'glass_bottles_550_grey'
          when 'GLS-CG-202' then component_name is not distinct from 'glass_bottles_550_blue'
          when 'GLS-CG-203' then component_name is not distinct from 'glass_bottles_550_green'
          else true
        end
      );
  end if;

  -- Historical monthly results store product names inside skuSales. Keep those
  -- names aligned with the mapping; SKU quantities and category totals do not change.
  update public.founder_product_monthly_cache c
  set dashboard = jsonb_set(
        c.dashboard,
        '{skuSales}',
        (
          select coalesce(
            jsonb_agg(
              case item->>'productSku'
                when 'GLS-CG-001' then jsonb_set(item, '{productName}', '"glass_bottles_750_grey"'::jsonb, true)
                when 'GLS-CG-002' then jsonb_set(item, '{productName}', '"glass_bottles_750_blue"'::jsonb, true)
                when 'GLS-CG-003' then jsonb_set(item, '{productName}', '"glass_bottles_750_green"'::jsonb, true)
                else item
              end order by ordinal
            ),
            '[]'::jsonb
          )
          from jsonb_array_elements(coalesce(c.dashboard->'skuSales', '[]'::jsonb))
            with ordinality as sales(item, ordinal)
        ),
        true
      ),
      built_at = now()
  where exists (
    select 1
    from jsonb_array_elements(coalesce(c.dashboard->'skuSales', '[]'::jsonb)) as sales(item)
    where item->>'productSku' in ('GLS-CG-001', 'GLS-CG-002', 'GLS-CG-003')
  );
end;
$$;
