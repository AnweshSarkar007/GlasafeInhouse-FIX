export type JsonRecord = Record<string, unknown>;

export interface CurrentUser {
  id?: string;
  employeeName?: string;
  userRole?: string;
  founderDashboardAccess?: boolean;
  [key: string]: unknown;
}

export interface ApiEnvelope<T = unknown> {
  success?: boolean;
  data?: T;
  error?: string;
  [key: string]: unknown;
}

export interface FounderRange {
  startDate?: string;
  endDate?: string;
  year?: string;
  month?: string;
  fromMonth?: string;
  toMonth?: string;
}

export interface DashboardBundle extends JsonRecord {
  [key: string]: unknown;
}

export interface MonthlyInput extends JsonRecord {
  period_month?: string;
}

export interface IncentiveReport extends JsonRecord {
  month?: string;
  period_month?: string;
  settings?: JsonRecord;
  [key: string]: unknown;
}

export interface IncentiveAgent {
  id: string;
  name: string;
}

export interface FounderApi {
  apiJson<T = unknown>(url: string, options?: RequestInit): Promise<T>;
}
