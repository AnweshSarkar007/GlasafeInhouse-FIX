import type { JsonRecord } from "../api/types";

export function record(value: unknown): JsonRecord {
  return value && typeof value === "object" ? value as JsonRecord : {};
}

export function dashboardOf(value: unknown): JsonRecord {
  const root = record(value);
  return record(root.dashboard || root.overview || root.data || root);
}

export function arrayAt(value: unknown, keys: string[]): unknown[] {
  const root = record(value);
  for (const key of keys) {
    if (Array.isArray(root[key])) return root[key] as unknown[];
  }
  return [];
}

export function scalar(value: unknown, keys: string[], fallback: unknown = 0): unknown {
  const root = record(value);
  for (const key of keys) if (root[key] !== undefined && root[key] !== null) return root[key];
  return fallback;
}

export function pointsFrom(value: unknown, keys: string[]): Array<{ label: string; value: number }> {
  return arrayAt(value, keys).map((entry, index) => {
    const row = record(entry);
    return { label: String(row.label || row.date || row.month || index + 1), value: Number(row.value ?? row.orders ?? row.total ?? 0) || 0 };
  });
}
