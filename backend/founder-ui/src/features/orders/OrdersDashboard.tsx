import { useState } from "react";
import { useFounderSection, useTargets } from "../../api/queries";
import type { FounderRange } from "../../api/types";
import { DashboardSectionFrame } from "../../components/DashboardLayout";
import { DataTable } from "../../components/DataTable";
import { MetricCard, MetricGrid } from "../../components/MetricCard";
import { RangeSelector, RefreshButton } from "../../components/Controls";
import { SectionState } from "../../components/States";
import { TrendChart } from "../../components/TrendChart";
import { dashboardOf, arrayAt, pointsFrom, scalar, record } from "../shared";
import { money, number, percent } from "../../utils/format";

export function OrdersDashboard({ range, onRangeChange, refreshToken, onRefresh }: { range: FounderRange; onRangeChange: (range: FounderRange) => void; refreshToken: number; onRefresh: () => void }) {
  const query = useFounderSection("orders", range, true, refreshToken);
  const targets = useTargets(false);
  const [mode, setMode] = useState<"daily" | "monthly">("daily");
  const data = dashboardOf(query.data);
  const totals = record(data.totals || data.summary);
  const cancellations = arrayAt(data, ["cancellationBreakdown", "cancellations", "cancelledBreakdown"]);
  const trend = pointsFrom(data, mode === "daily" ? ["dailyTrend", "daily", "trend"] : ["monthlyTrend", "monthly", "trend"]);
  const rows = arrayAt(data, ["reconciliation", "reconciliationRows", "orderRows"]);
  const empty = query.isSuccess && Object.keys(data).length === 0;
  const fromMonth = range.startDate?.slice(0, 7) || "";
  const toMonth = range.endDate?.slice(0, 7) || fromMonth;
  return <DashboardSectionFrame title="Orders" description="Monitor order volume, delivery outcomes, cancellations, and target performance." controls={<><RangeSelector from={fromMonth} to={toMonth} onChange={next => onRangeChange({ ...range, startDate: `${next.from}-01`, endDate: `${next.to}-31` })} /><RefreshButton onClick={onRefresh} loading={query.isFetching} /></>}><SectionState query={query} empty={empty}><MetricGrid><MetricCard label="Total orders" value={scalar(totals, ["totalOrders", "orders", "total"])} /><MetricCard label="Delivered" value={scalar(totals, ["delivered", "deliveredOrders"])} tone="green" /><MetricCard label="Cancelled" value={scalar(totals, ["cancelled", "cancelledOrders"])} tone="red" /><MetricCard label="Delivery rate" value={percent(scalar(totals, ["deliveryRate", "deliveredPct"], NaN))} tone="teal" /><MetricCard label="Net sales" value={money(scalar(totals, ["netSales", "totalSales", "deliveredSales"], NaN))} tone="amber" /></MetricGrid><div className="founder-two-column"><TrendChart title="Order trend" points={trend} mode={mode} onModeChange={setMode} /><section className="founder-card"><div className="founder-card-heading"><h3>Cancellation breakdown</h3><span className="founder-pill">{number(cancellations.length)} categories</span></div><DataTable columns={["Category", "Orders", "%"]} rows={cancellations.map(item => { const row = record(item); return [String(row.label || row.category || row.reason || "Other"), number(row.count ?? row.orders ?? 0), percent(row.percentage ?? row.percent ?? 0)]; })} empty="No cancellation records in this range." /></section></div><section className="founder-card"><div className="founder-card-heading"><h3>Reconciliation</h3><span className="founder-muted">Backend-derived values</span></div><DataTable columns={["Metric", "Value", "Status"]} rows={rows.map(item => { const row = record(item); return [String(row.label || row.metric || "Metric"), String(row.value ?? row.count ?? "—"), String(row.status || "Available")]; })} empty="No reconciliation details returned." /></section>{targets.data != null && <details className="founder-card founder-details"><summary>Targets history loaded</summary><pre>{JSON.stringify(targets.data, null, 2)}</pre></details>}</SectionState></DashboardSectionFrame>;
}
