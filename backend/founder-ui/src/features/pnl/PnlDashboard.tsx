import { useState } from "react";
import { useFounderSection } from "../../api/queries";
import { DashboardSectionFrame } from "../../components/DashboardLayout";
import { DataTable } from "../../components/DataTable";
import { MetricCard, MetricGrid } from "../../components/MetricCard";
import { MonthSelector, RefreshButton } from "../../components/Controls";
import { SectionState } from "../../components/States";
import { dashboardOf, arrayAt, record, scalar } from "../shared";
import { money, number, percent } from "../../utils/format";

export function PnlDashboard({ month, onMonthChange, onRefresh }: { month: string; onMonthChange: (month: string) => void; onRefresh: () => void }) {
  const [refreshToken, setRefreshToken] = useState(0);
  const query = useFounderSection("pnl", { month }, true, refreshToken);
  const data = dashboardOf(query.data);
  const sales = record(data.sales);
  const direct = record(data.directCosts);
  const calculations = record(data.calculations);
  const indirect = record(data.indirectCosts);
  const refresh = () => { setRefreshToken(value => value + 1); onRefresh(); };
  const costRows = Object.entries(indirect).map(([key, value]) => [key.replace(/[A-Z]/g, letter => ` ${letter}`).replace(/^./, value => value.toUpperCase()), money(value)]);
  return <DashboardSectionFrame title="P&L" description="Inspect backend-derived sales, direct costs, indirect costs, contribution, and performance." controls={<><MonthSelector value={month} onChange={onMonthChange} /><RefreshButton onClick={refresh} loading={query.isFetching} /></>}><SectionState query={query} empty={query.isSuccess && Object.keys(data).length === 0}><MetricGrid><MetricCard label="Net sales" value={money(scalar(sales, ["totalSalesNet", "totalSalesAfterCancellations", "deliveredSales"], NaN))} /><MetricCard label="Contribution" value={money(scalar(calculations, ["contribution"], NaN))} tone="green" /><MetricCard label="Final performance" value={money(scalar(calculations, ["finalPerformance", "platformLevelPerformance"], NaN))} tone="teal" /><MetricCard label="MER" value={scalar(calculations, ["mer"], "—")} /><MetricCard label="Bleed on sales" value={percent(scalar(calculations, ["bleedOnSalesPct"], NaN))} tone="red" /></MetricGrid><div className="founder-two-column"><section className="founder-card"><div className="founder-card-heading"><h3>Direct costs</h3></div><DataTable columns={["Cost", "Amount"]} rows={Object.entries(direct).map(([key, value]) => [key.replace(/[A-Z]/g, letter => ` ${letter}`).replace(/^./, value => value.toUpperCase()), money(value)])} /></section><section className="founder-card"><div className="founder-card-heading"><h3>Indirect costs</h3></div><DataTable columns={["Cost", "Amount"]} rows={costRows} /></section></div><section className="founder-card"><div className="founder-card-heading"><h3>Order and sales summary</h3><span className="founder-muted">{number(scalar(record(data.orders), ["total"], NaN))} orders</span></div><DataTable columns={["Metric", "Value"]} rows={Object.entries({ ...record(data.orders), ...record(data.pieces) }).map(([key, value]) => [key, number(value)])} /></section></SectionState></DashboardSectionFrame>;
}
