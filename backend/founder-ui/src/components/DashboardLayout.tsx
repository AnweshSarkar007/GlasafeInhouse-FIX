import type { ReactNode } from "react";

export type SectionId = "orders" | "products" | "customers" | "marketing" | "pnl" | "monthly-inputs" | "incentive-engine";

const sections: Array<{ id: SectionId; label: string }> = [
  { id: "orders", label: "Orders" },
  { id: "products", label: "Products" },
  { id: "customers", label: "Customers" },
  { id: "marketing", label: "Marketing" },
  { id: "pnl", label: "P&L" },
  { id: "monthly-inputs", label: "Monthly Inputs" },
  { id: "incentive-engine", label: "Incentive Engine" },
];

export function DashboardLayout({ active, onSectionChange, children, userName, onRefresh, refreshing }: { active: SectionId; onSectionChange: (section: SectionId) => void; children: ReactNode; userName?: string; onRefresh: () => void; refreshing: boolean }) {
  return <div className="founder-app"><aside className="founder-sidebar"><div className="founder-sidebar__eyebrow">Founder workspace</div><h1>Dashboard</h1><nav aria-label="Dashboard sections">{sections.map(section => <button key={section.id} className={active === section.id ? "is-active" : ""} onClick={() => onSectionChange(section.id)}>{section.label}</button>)}</nav><div className="founder-sidebar__footer">{userName || "Founder"}</div></aside><div className="founder-main"><header className="founder-header"><div><span className="founder-kicker">Glasafe Ops</span><h2>{sections.find(section => section.id === active)?.label}</h2></div><button className="founder-button founder-button--secondary" onClick={onRefresh} disabled={refreshing}>{refreshing ? "Refreshing…" : "Refresh data"}</button></header><div className="founder-content">{children}</div></div></div>;
}

export function DashboardSectionFrame({ title, description, controls, children }: { title: string; description: string; controls?: ReactNode; children: ReactNode }) {
  return <div className="founder-section"><div className="founder-section__intro"><div><h3>{title}</h3><p>{description}</p></div>{controls && <div className="founder-section__controls">{controls}</div>}</div>{children}</div>;
}
