import type { ApiEnvelope, FounderApi } from "./types";

declare global {
  interface Window {
    PremiumUX?: FounderApi & { applyNavAccess?: (user: unknown) => void; initLogout?: () => void; toast?: (message: string, tone?: string) => void };
  }
}

export class FounderApiError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "FounderApiError";
    this.status = status;
  }
}

function fallbackApiJson<T>(url: string, options?: RequestInit): Promise<T> {
  return fetch(url, { credentials: "same-origin", ...options }).then(async response => {
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.success === false) {
      throw new FounderApiError(payload?.error || response.statusText || "Request failed", response.status);
    }
    return payload as T;
  });
}

export function apiJson<T = unknown>(url: string, options?: RequestInit): Promise<T> {
  const request = window.PremiumUX?.apiJson;
  return request ? request<T>(url, options) : fallbackApiJson<T>(url, options);
}

export async function loadCurrentUser(): Promise<unknown> {
  return apiJson<ApiEnvelope<{ user?: unknown }>>("/api/auth/me");
}

export function unwrap<T>(payload: T | ApiEnvelope<T>): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    return (payload as ApiEnvelope<T>).data as T;
  }
  return payload as T;
}
