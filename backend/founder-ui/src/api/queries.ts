import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiJson } from "./client";
import type { CurrentUser, FounderRange, IncentiveAgent, IncentiveReport, JsonRecord } from "./types";
import { isoMonth } from "../utils/dates";

export const queryKeys = {
  user: ["founder", "user"] as const,
  section: (section: string, range: FounderRange | string) => ["founder", section, range] as const,
  monthlyInputs: (month: string) => ["founder", "monthly-inputs", month] as const,
  targets: ["founder", "targets"] as const,
  incentiveAgents: ["founder", "incentive-agents"] as const,
  incentiveReport: (from: string, to: string) => ["founder", "incentive-report", from, to] as const,
};

const queryOptions = {
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  refetchOnMount: true,
};

function rangeParams(range: FounderRange): string {
  const params = new URLSearchParams();
  if (range.startDate && range.endDate) {
    params.set("range", "custom");
    params.set("from", range.startDate);
  }
  if (range.endDate) params.set("to", range.endDate);
  if (range.month) params.set("month", range.month);
  return params.toString();
}

export function useCurrentUser() {
  return useQuery({
    queryKey: queryKeys.user,
    queryFn: async ({ signal }) => apiJson<{ success?: boolean; user?: CurrentUser }>("/api/auth/me", { signal }),
    ...queryOptions,
    staleTime: 5 * 60 * 1000,
  });
}

export function useFounderSection(section: "orders" | "products" | "customers" | "pnl" | "marketing", range: FounderRange, enabled: boolean, refreshToken: number) {
  const query = useQuery({
    queryKey: queryKeys.section(section, range),
    queryFn: ({ signal }) => apiJson(`/api/founder/${section}?${rangeParams(range)}${refreshToken ? "&refresh=1" : ""}`, { signal }),
    enabled,
    ...queryOptions,
    staleTime: refreshToken || (section !== "pnl" && section !== "marketing" && range.endDate?.slice(0, 7) === isoMonth()) ? 0 : Infinity,
  });
  useEffect(() => { if (enabled && refreshToken > 0) void query.refetch(); }, [enabled, query.refetch, refreshToken]);
  return query;
}

export function useMonthlyInputs(month: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.monthlyInputs(month),
    queryFn: ({ signal }) => apiJson(`/api/founder/monthly-inputs?month=${encodeURIComponent(month)}`, { signal }),
    enabled,
    ...queryOptions,
    staleTime: Infinity,
  });
}

export function useTargets(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.targets,
    queryFn: ({ signal }) => apiJson("/api/founder/orders/targets/history?limit=24", { signal }),
    enabled,
    ...queryOptions,
    staleTime: Infinity,
  });
}

export function useIncentiveAgents(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.incentiveAgents,
    queryFn: ({ signal }) => apiJson<{ agents?: IncentiveAgent[] }>("/api/incentive-engine/agents", { signal }),
    enabled,
    ...queryOptions,
    staleTime: Infinity,
  });
}

export function useIncentiveReport(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.incentiveReport(from, to),
    queryFn: ({ signal }) => apiJson<{ months?: IncentiveReport[] }>(`/api/incentive-engine/report?from_month=${from}&to_month=${to}`, { signal }),
    enabled,
    ...queryOptions,
    staleTime: Infinity,
  });
}

export function useFounderMutation<TPayload extends JsonRecord, TResult = unknown>(url: string, method: "POST" | "DELETE" = "POST") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: TPayload) => apiJson<TResult>(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["founder"] }),
  });
}
