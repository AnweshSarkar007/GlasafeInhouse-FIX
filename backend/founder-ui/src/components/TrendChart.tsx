import { number } from "../utils/format";

export function TrendChart({ title, points, mode, onModeChange }: { title: string; points: Array<{ label: string; value: number }>; mode: "daily" | "monthly"; onModeChange?: (mode: "daily" | "monthly") => void }) {
  const max = Math.max(...points.map(point => point.value), 1);
  const width = 720;
  const height = 220;
  const path = points.map((point, index) => {
    const x = points.length <= 1 ? width / 2 : (index / (points.length - 1)) * (width - 24) + 12;
    const y = height - 24 - (point.value / max) * (height - 48);
    return `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
  return <section className="founder-chart-card"><div className="founder-card-heading"><h3>{title}</h3>{onModeChange && <div className="founder-segmented" role="group" aria-label="Chart granularity"><button className={mode === "daily" ? "is-active" : ""} onClick={() => onModeChange("daily")}>Daily</button><button className={mode === "monthly" ? "is-active" : ""} onClick={() => onModeChange("monthly")}>Monthly</button></div>}</div><svg className="founder-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title} tabIndex={0}><path className="founder-chart__guide" d={`M12 ${height - 24}H${width - 12}`} /><path className="founder-chart__line" d={path} /><g>{points.map((point, index) => { const x = points.length <= 1 ? width / 2 : (index / (points.length - 1)) * (width - 24) + 12; const y = height - 24 - (point.value / max) * (height - 48); return <circle key={`${point.label}-${index}`} cx={x} cy={y} r="4"><title>{`${point.label}: ${number(point.value)}`}</title></circle>; })}</g></svg><div className="founder-chart__labels">{points.slice(0, 8).map(point => <span key={point.label}>{point.label}</span>)}</div></section>;
}
