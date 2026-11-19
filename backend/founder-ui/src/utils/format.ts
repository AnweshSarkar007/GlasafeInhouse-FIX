export function money(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(number);
}

export function number(value: unknown): string {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return "—";
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(numberValue);
}

export function percent(value: unknown): string {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return "—";
  return `${numberValue.toFixed(1)}%`;
}

export function valueAt(record: unknown, keys: string[], fallback: unknown = 0): unknown {
  if (!record || typeof record !== "object") return fallback;
  for (const key of keys) {
    if (key in record) return (record as Record<string, unknown>)[key];
  }
  return fallback;
}
