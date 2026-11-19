import { useEffect, useMemo, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCurrentUser } from "../api/queries";
import { monthRange, isoMonth, previousMonths } from "../utils/dates";
import type { FounderRange } from "../api/types";
import { DashboardLayout, type SectionId } from "../components/DashboardLayout";
import { LoadingState, ErrorState } from "../components/States";
import { SectionErrorBoundary } from "./SectionErrorBoundary";
import { OrdersDashboard } from "../features/orders/OrdersDashboard";
import { ProductsDashboard } from "../features/products/ProductsDashboard";
import { CustomersDashboard } from "../features/customers/CustomersDashboard";
import { MarketingDashboard } from "../features/marketing/MarketingDashboard";
import { PnlDashboard } from "../features/pnl/PnlDashboard";
import { MonthlyInputsDashboard } from "../features/monthly-inputs/MonthlyInputsDashboard";
import { IncentiveEngineDashboard } from "../features/incentive-engine/IncentiveEngineDashboard";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: false } } });
const validSections: SectionId[] = ["orders", "products", "customers", "marketing", "pnl", "monthly-inputs", "incentive-engine"];

let trimmingHistoricalCache = false;
queryClient.getQueryCache().subscribe(() => {
  if (trimmingHistoricalCache) return;
  for (const section of ["orders", "products", "customers"]) {
    const queries = queryClient.getQueryCache().getAll().filter(query => query.queryKey[0] === "founder" && query.queryKey[1] === section);
    if (queries.length <= 24) continue;
    const oldest = [...queries].sort((left, right) => (left.state.dataUpdatedAt || 0) - (right.state.dataUpdatedAt || 0))[0];
    trimmingHistoricalCache = true;
    queryClient.removeQueries({ queryKey: oldest.queryKey, exact: true });
    trimmingHistoricalCache = false;
  }
});

function sectionFromHash(): SectionId { const hash = window.location.hash.replace(/^#/, "") as SectionId; return validSections.includes(hash) ? hash : "orders"; }

function defaultRange(): FounderRange { const month = isoMonth(); const dates = monthRange(month); return { ...dates, fromMonth: month, toMonth: month }; }

function DashboardApp() {
  const user = useCurrentUser();
  const [section, setSection] = useState<SectionId>(sectionFromHash);
  const [range, setRange] = useState<FounderRange>(defaultRange);
  const [month, setMonth] = useState(isoMonth);
  const [rangeRefreshTokens, setRangeRefreshTokens] = useState({ orders: 0, products: 0, customers: 0 });
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const onHashChange = () => setSection(sectionFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    const current = user.data?.user;
    if (current) window.PremiumUX?.applyNavAccess?.(current);
  }, [user.data]);

  const sectionChange = (next: SectionId) => { setSection(next); window.history.replaceState(null, "", `#${next}`); };
  const refresh = async () => { setRefreshing(true); if (section === "orders" || section === "products" || section === "customers") setRangeRefreshTokens(current => ({ ...current, [section]: current[section] + 1 })); if (section === "monthly-inputs" || section === "incentive-engine") await queryClient.invalidateQueries({ queryKey: ["founder", section] }); window.setTimeout(() => setRefreshing(false), 300); };
  const currentUserName = String(user.data?.user?.employeeName || user.data?.user?.name || "Founder");
  const body = useMemo(() => {
    if (section === "orders") return <OrdersDashboard range={range} onRangeChange={setRange} refreshToken={rangeRefreshTokens.orders} onRefresh={refresh} />;
    if (section === "products") return <ProductsDashboard range={range} onRangeChange={setRange} refreshToken={rangeRefreshTokens.products} onRefresh={refresh} />;
    if (section === "customers") return <CustomersDashboard range={range} onRangeChange={setRange} refreshToken={rangeRefreshTokens.customers} onRefresh={refresh} />;
    if (section === "marketing") return <MarketingDashboard month={month} onMonthChange={setMonth} onRefresh={refresh} />;
    if (section === "pnl") return <PnlDashboard month={month} onMonthChange={setMonth} onRefresh={refresh} />;
    if (section === "monthly-inputs") return <MonthlyInputsDashboard month={month} onMonthChange={setMonth} />;
    return <IncentiveEngineDashboard month={month} onMonthChange={setMonth} />;
  }, [month, range, rangeRefreshTokens, section]);

  if (user.isPending) return <LoadingState label="Checking founder dashboard access…" />;
  if (user.isError) return <ErrorState error={user.error} onRetry={() => void user.refetch()} />;
  if (user.data?.success === false || !user.data?.user) return <ErrorState error="Your session has expired. Please sign in again." />;
  return <DashboardLayout active={section} onSectionChange={sectionChange} userName={currentUserName} onRefresh={refresh} refreshing={refreshing}><SectionErrorBoundary>{body}</SectionErrorBoundary></DashboardLayout>;
}

export function App() { return <QueryClientProvider client={queryClient}><DashboardApp /></QueryClientProvider>; }

export { previousMonths };
