import type { ReactNode } from "react";
import { number } from "../utils/format";

export function MetricCard({ label, value, detail, tone = "blue" }: { label: string; value: unknown; detail?: string; tone?: string }) {
  const display = typeof value === "string" ? value : number(value);
  return <article className={`founder-metric-card founder-metric-card--${tone}`}><span className="founder-metric-card__label">{label}</span><strong>{display}</strong>{detail && <small>{detail}</small>}</article>;
}

export function MetricGrid({ children }: { children: ReactNode }) {
  return <div className="founder-metric-grid">{children}</div>;
}
