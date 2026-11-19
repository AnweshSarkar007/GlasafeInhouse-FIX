import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app/App";

beforeEach(() => {
  window.location.hash = "#orders";
  window.PremiumUX = { apiJson: vi.fn(async (url: string) => (url === "/api/auth/me" ? { success: true, user: { employeeName: "Test Founder" } } : { success: true, dashboard: { totals: { totalOrders: 3, delivered: 2, cancelled: 1 }, dailyTrend: [] } }) as any) };
});

describe("Founder dashboard shell", () => {
  it("renders the default section and all section navigation", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
    expect(await screen.findByRole("heading", { name: "Orders", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Incentive Engine" })).toBeInTheDocument();
  });
});
