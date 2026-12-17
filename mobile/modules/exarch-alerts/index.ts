import { requireOptionalNativeModule } from "expo";

export interface PermissionAnswer {
  readonly granted: boolean;
}

interface ExarchAlertsModule {
  startAlerts(hives: string): void;
  stopAlerts(): void;
  requestNotificationPermission(): Promise<PermissionAnswer>;
}

export const ExarchAlerts = requireOptionalNativeModule<ExarchAlertsModule>("ExarchAlerts");
