import { useState } from "react";
import { useFounderSection } from "../../api/queries";
import type { FounderRange } from "../../api/types";
import { DashboardSectionFrame } from "../../components/DashboardLayout";
import { DataTable } from "../../components/DataTable";
import { MetricCard, MetricGrid } from "../../components/MetricCard";
import { RangeSelector, RefreshButton } from "../../components/Controls";
import { SectionState } from "../../components/States";
import { dashboardOf, arrayAt, record, scalar } from "../shared";
import { number, percent } from "../../utils/format";

export function ProductsDashboard({ range, onRangeChange, refreshToken, onRefresh }: { range: FounderRange; onRangeChange: (range: FounderRange) => void; refreshToken: number; onRefresh: () => void }) {
  const query = useFounderSection("products", range, true, refreshToken);
  const [view, setView] = useState<"sku" | "category">("sku");
  const data = dashboardOf(query.data);
  const totals = record(data.totals);
  const skuRows = arrayAt(data, ["skuSales", "topSkus", "products"]);
  const categoryRows = arrayAt(data, ["categorySales", "categories"]);
  const rows = view === "sku" ? skuRows : categoryRows;
  const totalUnits = Number(scalar(totals, ["totalUnits", "units", "totalPieces"], 0)) || 0;
  const fromMonth = range.startDate?.slice(0, 7) || "";
  const toMonth = range.endDate?.slice(0, 7) || fromMonth;
  return <DashboardSectionFrame title="Products" description="Understand best sellers, category contribution, and delivered product mix." controls={<><RangeSelector from={fromMonth} to={toMonth} onChange={next => onRangeChange({ ...range, startDate: `${next.from}-01`, endDate: `${next.to}-31` })} /><RefreshButton onClick={onRefresh} loading={query.isFetching} /></>}><SectionState query={query} empty={query.isSuccess && totalUnits === 0 && rows.length === 0}><MetricGrid><MetricCard label="Units sold" value={number(totalUnits)} /><MetricCard label="SKUs" value={number(skuRows.length)} tone="teal" /><MetricCard label="Categories" value={number(categoryRows.length)} tone="amber" /></MetricGrid><section className="founder-card"><div className="founder-card-heading"><h3>Sales mix</h3><div className="founder-segmented"><button className={view === "sku" ? "is-active" : ""} onClick={() => setView("sku")}>SKU</button><button className={view === "category" ? "is-active" : ""} onClick={() => setView("category")}>Category</button></div></div><DataTable columns={[view === "sku" ? "SKU" : "Category", "Units", "% of units"]} rows={rows.map(item => { const row = record(item); const units = Number(row.units ?? row.quantity ?? row.totalUnits ?? row.count ?? 0) || 0; return [String(row.name || row.sku || row.category || "Unnamed"), number(units), percent(totalUnits ? units / totalUnits * 100 : 0)]; })} empty="No delivered product sales matched the selected range." /></section></SectionState></DashboardSectionFrame>;
}
