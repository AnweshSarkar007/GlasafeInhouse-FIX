import { useState } from "react";
import { useFounderMutation, useIncentiveAgents, useIncentiveReport } from "../../api/queries";
import { apiJson } from "../../api/client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DashboardSectionFrame } from "../../components/DashboardLayout";
import { MonthSelector, RangeSelector, RefreshButton } from "../../components/Controls";
import { DataTable } from "../../components/DataTable";
import { ErrorState, LoadingState } from "../../components/States";
import { arrayAt, record } from "../shared";
import { money, number, percent } from "../../utils/format";
import type { IncentiveReport } from "../../api/types";

function poolRows(pool: unknown, onRemove: (id: string) => void) {
  return arrayAt(pool, ["agents"]).map(agent => { const row = record(agent); const id = String(row.assignment_id || ""); return [String(row.agent_name || row.agent_user_id || "Unknown"), money(row.share), row.c2pCount == null ? "—" : number(row.c2pCount), id ? <button className="founder-button founder-button--secondary" onClick={() => onRemove(id)}>Remove</button> : "—"]; });
}

function PoolCard({ title, pool, month, teamCode, agents, onAssign, onRemove, assigning }: { title: string; pool: unknown; month: string; teamCode: string; agents: Array<{ id: string; name: string }>; onAssign: (payload: Record<string, unknown>) => void; onRemove: (id: string) => void; assigning: boolean }) {
  const data = record(pool);
  const assigned = new Set(arrayAt(data, ["agents"]).map(agent => String(record(agent).agent_user_id)));
  const [agent, setAgent] = useState("");
  const assignment = () => { if (!agent) return; onAssign({ assignment_date: `${month}-01`, agent_user_id: agent, team_code: teamCode, position_index: 0, preserve_history: true }); };
  return <section className="founder-card"><div className="founder-card-heading"><div><h3>{title}</h3><span className="founder-muted">{number(data.agentCount)} agents · {money(data.totalPool)} pool</span></div><span className="founder-pill">{data.perAgent == null ? "—" : money(data.perAgent)} / agent</span></div><DataTable columns={["Agent", "Payout", "Count", "Action"]} rows={poolRows(pool, onRemove)} empty="No agents assigned for this month." /><div className="founder-inline-form"><select value={agent} onChange={event => setAgent(event.target.value)}><option value="">Add agent</option>{agents.filter(item => !assigned.has(String(item.id))).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select><button className="founder-button" disabled={!agent || assigning} onClick={assignment}>{assigning ? "Adding…" : "Add"}</button></div></section>;
}

export function IncentiveEngineDashboard({ month, onMonthChange }: { month: string; onMonthChange: (month: string) => void }) {
  const [from, setFrom] = useState(month);
  const [to, setTo] = useState(month);
  const report = useIncentiveReport(from, to, true);
  const agentsQuery = useIncentiveAgents(true);
  const assign = useFounderMutation<Record<string, unknown>>("/api/team-performance/assignments");
  const client = useQueryClient();
  const remove = useMutation({ mutationFn: (id: string) => apiJson(`/api/team-performance/assignments/${encodeURIComponent(id)}`, { method: "DELETE" }), onSuccess: () => client.invalidateQueries({ queryKey: ["founder"] }) });
  const saveSettings = useFounderMutation<Record<string, unknown>>("/api/incentive-engine/settings");
  const months = Array.isArray(report.data?.months) ? report.data.months : [];
  const agents = agentsQuery.data?.agents || [];
  return <DashboardSectionFrame title="Incentive Engine" description="Review incentive pools, rate ladders, settings, and agent assignments by month." controls={<><MonthSelector value={month} onChange={value => { onMonthChange(value); setFrom(value); setTo(value); }} /><RefreshButton onClick={() => { void report.refetch(); void agentsQuery.refetch(); }} loading={report.isFetching || agentsQuery.isFetching} /></>}><div className="founder-card"><div className="founder-card-heading"><h3>Report range</h3><span className="founder-muted">Reports are loaded on demand.</span></div><RangeSelector from={from} to={to} onChange={next => { setFrom(next.from); setTo(next.to); }} /></div>{report.isPending || agentsQuery.isPending ? <LoadingState label="Loading incentive report…" /> : report.isError ? <ErrorState error={report.error} onRetry={() => void report.refetch()} /> : months.length === 0 ? <div className="founder-state">No months found.</div> : months.map((monthData: IncentiveReport) => { const period = String(monthData.periodMonth || monthData.period_month || month); const settings = record(monthData.settings); return <article className="founder-incentive-month" key={period}><div className="founder-month-heading"><h3>{period}</h3><span className="founder-pill">{monthData.isDefaultSettings ? "Default settings" : "Saved settings"}</span></div><div className="founder-three-column"><PoolCard title="ABC" pool={monthData.abc} month={period.slice(0, 7)} teamCode="ABC" agents={agents} onAssign={payload => void assign.mutateAsync(payload)} onRemove={id => void remove.mutateAsync(id)} assigning={assign.isPending || remove.isPending} /><PoolCard title="OPS + NDR/RTO" pool={monthData.opsNdr} month={period.slice(0, 7)} teamCode="OFD_NDR_RTO" agents={agents} onAssign={payload => void assign.mutateAsync(payload)} onRemove={id => void remove.mutateAsync(id)} assigning={assign.isPending || remove.isPending} /><PoolCard title="CS + COD" pool={monthData.csCod} month={period.slice(0, 7)} teamCode="CS" agents={agents} onAssign={payload => void assign.mutateAsync(payload)} onRemove={id => void remove.mutateAsync(id)} assigning={assign.isPending || remove.isPending} /></div><details className="founder-card founder-details"><summary>Settings</summary><form className="founder-form-grid" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); const values: Record<string, unknown> = { from_month: period.slice(0, 7), to_month: period.slice(0, 7) }; form.forEach((value, key) => { values[key] = value; }); void saveSettings.mutateAsync(values); }}>{Object.entries(settings).filter(([key]) => !["updatedAt", "updatedByName"].includes(key)).map(([key, value]) => <label className="founder-control" key={key}><span>{key}</span><input name={key} type={key === "notes" ? "text" : "number"} step="any" defaultValue={String(value ?? "")} /></label>)}<button className="founder-button" disabled={saveSettings.isPending}>{saveSettings.isPending ? "Saving…" : "Save settings"}</button></form>{saveSettings.isSuccess && <p className="founder-form-message">Settings saved.</p>}{saveSettings.isError && <p className="founder-form-message is-error">{String(saveSettings.error)}</p>}</details></article>; })}</DashboardSectionFrame>;
}
