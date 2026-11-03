# Product mapping categories

`public.product_map_items` maps Shopify order SKUs to reportable product components. Its `category` field is the canonical category consumed by Founder Products; `component_name` retains the size and color variant used for SKU-level reporting.

Each Shopify SKU belongs in `sku_code`; component rows use `component_sku_code`, `component_name`, and the number of component units in `quantity`. A bundle can have multiple component rows under one Shopify SKU. `db_price` supplies the Creator Execution product picker and its Product Cost calculation. A mapping with no price can still feed Founder Products, but it is omitted from the creator picker until a price is set.

New mappings normally require no product-specific backend or report edits: Shopify sync already captures order line-item SKUs, Founder Products expands them through this table, and the Creator Execution picker reads its component names and prices. Productwise grouping removes recognized color suffixes in `frontend/founder-dashboard.html`; add a suffix there when a new color should be combined with its product family. When mappings change, refresh affected completed Founder Products months so their cached summaries are rebuilt.

`db_price` must allow NULL so unknown prices stay out of the Creator Execution picker instead of being treated as zero. The 2026-11-03 live mapping update found this column was NOT NULL and changed it to nullable before inserting the new rows; the current schema must preserve that condition.

## Bottle category invariant

All glass water bottle sizes belong to category `bottles`. Component names include both size and color so 550 ml and 750 ml sales remain distinguishable in SKU-level reporting:

| Component SKU | Component name | Category |
| --- | --- | --- |
| `GLS-CG-001` | `glass_bottles_750_grey` | `bottles` |
| `GLS-CG-002` | `glass_bottles_750_blue` | `bottles` |
| `GLS-CG-003` | `glass_bottles_750_green` | `bottles` |
| `GLS-CG-201` | `glass_bottles_550_grey` | `bottles` |
| `GLS-CG-202` | `glass_bottles_550_blue` | `bottles` |
| `GLS-CG-203` | `glass_bottles_550_green` | `bottles` |

A live check constraint, `product_map_items_no_legacy_glass_bottles_category`, prevents the old category value `glass_bottles` from being entered again. `product_map_bottle_component_name_chk` enforces the size-and-color name for these six component SKUs. Founder Products also normalizes a legacy `glass_bottles` value to `bottles` as a read-side compatibility guard. That guard protects reporting if old values appear in another source or cached result.

## Updates and verification

Product-map category and component-name changes are database changes; changing a report query alone does not correct the source mapping. The category normalization and constraint are recorded in [product_map_bottle_category_invariant.sql](../backend/sql/product_map_bottle_category_invariant.sql). The size/color naming correction, constraint, and cached-label synchronization are recorded in [product_map_bottle_component_names.sql](../backend/sql/product_map_bottle_component_names.sql). Both are idempotent and validate the canonical source mapping.

The Founder Products monthly cache stores SKU names, quantities, and category totals. After a category-only correction, confirm cached months contain a single `bottles` category row. After a component-name correction, synchronize saved `skuSales` labels; quantities and category totals should remain unchanged. Never change component SKU codes or map quantities as part of a naming correction.
