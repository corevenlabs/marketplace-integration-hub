export interface ConnectionResult {
  connected: boolean;
  provider: string;
  checkedAt: string;
  latencyMs?: number;
  message?: string;
}