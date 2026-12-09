export type PiUpdateAction = "status" | "check" | "install" | "enable" | "disable";
export interface PiUpdateStatus {
  current: string;
  bundled: string;
  latest?: string;
  pending?: string;
  auto: boolean;
  busy: boolean;
  available: boolean;
  checked?: number;
  error?: string;
}
