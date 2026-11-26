import { monthLabel, previousMonths, isFutureMonth } from "../utils/dates";

export function RefreshButton({ onClick, loading = false }: { onClick: () => void; loading?: boolean }) {
  return <button className="founder-button founder-button--secondary" type="button" onClick={onClick} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>;
}

export function MonthSelector({ value, onChange, label = "Month" }: { value: string; onChange: (value: string) => void; label?: string }) {
  const months = previousMonths(25).filter(month => !isFutureMonth(month));
  return <label className="founder-control"><span>{label}</span><select value={value} onChange={event => onChange(event.target.value)}>{months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}</select></label>;
}

export function RangeSelector({ from, to, onChange }: { from: string; to: string; onChange: (next: { from: string; to: string }) => void }) {
  const months = previousMonths(25).filter(month => !isFutureMonth(month));
  return <div className="founder-range-selector"><label className="founder-control"><span>From</span><select value={from} onChange={event => onChange({ from: event.target.value, to })}>{months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}</select></label><label className="founder-control"><span>To</span><select value={to} onChange={event => onChange({ from, to: event.target.value })}>{months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}</select></label></div>;
}
