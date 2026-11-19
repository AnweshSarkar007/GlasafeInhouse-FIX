import { useState } from "react";
import { useFounderSection } from "../../api/queries";
import type { FounderRange } from "../../api/types";
import { DashboardSectionFrame } from "../../components/DashboardLayout";
import { MetricCard, MetricGrid } from "../../components/MetricCard";
import { MonthSelector, RefreshButton } from "../../components/Controls";
import { SectionState } from "../../components/States";
import { dashboardOf, record, scalar } from "../shared";
import { money, number, percent } from "../../utils/format";

export function MarketingDashboard({ month, onMonthChange, onRefresh }: { month: string; onMonthChange: (month: string) => void; onRefresh: () => void }) {
  const [refreshToken, setRefreshToken] = useState(0);
  const query = useFounderSection("marketing", { month }, true, refreshToken);
  const data = dashboardOf(query.data);
  const spend = record(data.spend);
  const customers = record(data.customers);
  const refresh = () => { setRefreshToken(value => value + 1); onRefresh(); };
  return <DashboardSectionFrame title="Marketing" description="Review acquisition spend, efficiency, and customer mix for a selected month." controls={<><MonthSelector value={month} onChange={onMonthChange} /><RefreshButton onClick={refresh} loading={query.isFetching} /></>}><SectionState query={query} empty={query.isSuccess && Object.keys(data).length === 0}><MetricGrid><MetricCard label="Meta spend" value={money(scalar(spend, ["metaSpend"], NaN))} /><MetricCard label="Google spend" value={money(scalar(spend, ["googleSpend"], NaN))} tone="teal" /><MetricCard label="Total spend" value={money(scalar(spend, ["totalSpend"], NaN))} tone="amber" /><MetricCard label="ROAS" value={scalar(data, ["roas"], "—")} tone="green" /><MetricCard label="MER" value={scalar(data, ["mer"], "—")} /><MetricCard label="CAC" value={money(scalar(data, ["cac"], NaN))} tone="red" /></MetricGrid><section className="founder-card"><div className="founder-card-heading"><h3>Customer acquisition</h3><span className="founder-muted">{String(data.statusText || data.queryState || "Up to date")}</span></div><div className="founder-inline-stats"><span>New <strong>{number(scalar(customers, ["newCustomers"], NaN))}</strong></span><span>Returning <strong>{number(scalar(customers, ["returningCustomers", "returnCustomers"], NaN))}</strong></span><span>Return rate <strong>{percent(scalar(customers, ["returnPct"], NaN))}</strong></span></div></section></SectionState></DashboardSectionFrame>;
}
