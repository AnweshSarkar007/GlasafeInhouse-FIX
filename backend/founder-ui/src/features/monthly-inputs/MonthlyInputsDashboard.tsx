import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useFounderMutation, useMonthlyInputs } from "../../api/queries";
import { DashboardSectionFrame } from "../../components/DashboardLayout";
import { MonthSelector, RefreshButton } from "../../components/Controls";
import { ErrorState, LoadingState } from "../../components/States";
import { record } from "../shared";
import { money } from "../../utils/format";

const groups = [
  { title: "Product and Ads", fields: [["costOfProduct", "Cost of Product"], ["adSpendsGoogle", "Ad Spends (Google)"], ["adSpendsMeta", "Ad Spends (Meta)"]] },
  { title: "Shipping and Platform", fields: [["shippingChargesShiprocket", "Shipping Charges - Shiprocket"], ["shippingChargesDelhivery", "Shipping Charges - Delhivery"], ["shippingChargesShadowfax", "Shipping Charges - Shadowfax"], ["shiprocketPlatformFees", "Shiprocket Platform Fees"], ["shopifyCommission", "Shopify Commission"], ["shopifyPlatformFees", "Shopify Platform Fees"], ["shopifyAppsFees", "Shopify Apps Fees"], ["gokwikCommission", "GoKwik Commission"], ["gokwikEngageFees", "GoKwik Engage Fees"], ["gokwikEngageMarketing", "GoKwik Engage Marketing"]] },
  { title: "Team and Creative", fields: [["marketingTeamExpense", "Marketing Exp - Marketing Team"], ["shootCost", "Shoot Cost"], ["abandonedCartClosingTeam", "Abandoned Cart Closing Team"], ["agencyCost", "Agency Cost"], ["websiteTeamCost", "Website Team Cost"]] }
];

export function MonthlyInputsDashboard({ month, onMonthChange }: { month: string; onMonthChange: (month: string) => void }) {
  const query = useMonthlyInputs(month, true);
  const save = useFounderMutation<Record<string, unknown>>("/api/founder/monthly-inputs");
  const source = useMemo(() => {
    const payload = query.data && typeof query.data === "object" ? query.data as Record<string, unknown> : {};
    return record(payload.inputs || payload.data || payload);
  }, [query.data]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => { const next: Record<string, string> = {}; groups.flatMap(group => group.fields).forEach(([key]) => { next[key] = source[key] == null ? "" : String(source[key]); }); setDraft(next); }, [source, month]);
  const submit = (event: FormEvent) => { event.preventDefault(); void save.mutateAsync({ month, ...draft }); };
  return <DashboardSectionFrame title="Monthly Inputs" description="Maintain the controlled finance inputs that feed P&L and marketing reporting." controls={<><MonthSelector value={month} onChange={onMonthChange} /><RefreshButton onClick={() => void query.refetch()} loading={query.isFetching} /></>}>
    {query.isPending ? <LoadingState label="Loading saved inputs…" /> : query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <form className="founder-form" onSubmit={submit}>{groups.map(group => <fieldset className="founder-card" key={group.title}><legend>{group.title}</legend><div className="founder-form-grid">{group.fields.map(([key, label]) => <label className="founder-control" key={key}><span>{label}</span><input inputMode="decimal" value={draft[key] || ""} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} placeholder="0" /></label>)}</div></fieldset>)}<div className="founder-form-actions"><span className={save.isError ? "founder-form-message is-error" : "founder-form-message"}>{save.isSuccess ? "Inputs saved." : save.isError ? String(save.error) : "Draft values are preserved until saved."}</span><button className="founder-button" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save inputs"}</button></div><p className="founder-muted">Preview: {money(draft.costOfProduct || 0)} product cost</p></form>}
  </DashboardSectionFrame>;
}
