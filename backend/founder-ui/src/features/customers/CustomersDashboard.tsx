import { useFounderSection } from "../../api/queries";
import type { FounderRange } from "../../api/types";
import { DashboardSectionFrame } from "../../components/DashboardLayout";
import { DataTable } from "../../components/DataTable";
import { MetricCard, MetricGrid } from "../../components/MetricCard";
import { RangeSelector, RefreshButton } from "../../components/Controls";
import { SectionState } from "../../components/States";
import { dashboardOf, arrayAt, record, scalar } from "../shared";
import { money, number, percent } from "../../utils/format";

export function CustomersDashboard({ range, onRangeChange, refreshToken, onRefresh }: { range: FounderRange; onRangeChange: (range: FounderRange) => void; refreshToken: number; onRefresh: () => void }) {
  const query = useFounderSection("customers", range, true, refreshToken);
  const data = dashboardOf(query.data);
  const totals = record(data.totals);
  const total = Number(scalar(totals, ["totalCustomers", "customers", "total"], 0)) || 0;
  const rows = arrayAt(data, ["newVsReturning", "customerRows", "customers"]);
  const fromMonth = range.startDate?.slice(0, 7) || "";
  const toMonth = range.endDate?.slice(0, 7) || fromMonth;
  return <DashboardSectionFrame title="Customers" description="Track new, returning, and average-order-value trends from delivered activity." controls={<><RangeSelector from={fromMonth} to={toMonth} onChange={next => onRangeChange({ ...range, startDate: `${next.from}-01`, endDate: `${next.to}-31` })} /><RefreshButton onClick={onRefresh} loading={query.isFetching} /></>}><SectionState query={query} empty={query.isSuccess && total === 0 && rows.length === 0}><MetricGrid><MetricCard label="Total customers" value={number(total)} /><MetricCard label="New customers" value={number(scalar(totals, ["newCustomers"], 0))} tone="green" /><MetricCard label="Returning" value={number(scalar(totals, ["returningCustomers"], 0))} tone="amber" /><MetricCard label="AOV" value={money(scalar(totals, ["avgOrderValue", "aov"], NaN))} tone="teal" /></MetricGrid><section className="founder-card"><div className="founder-card-heading"><h3>New versus returning</h3><span className="founder-muted">Customers with activity in the range</span></div><DataTable columns={["Period", "New", "Returning", "Total"]} rows={rows.map(item => { const row = record(item); const fresh = Number(row.newCustomers ?? row.new ?? 0) || 0; const returning = Number(row.returningCustomers ?? row.returning ?? 0) || 0; return [String(row.label || row.month || row.date || "Period"), number(fresh), number(returning), number(row.total ?? fresh + returning)]; })} /></section></SectionState></DashboardSectionFrame>;
}
