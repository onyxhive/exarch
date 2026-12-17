import { useEffect } from "react";
import { ExarchAlerts } from "../../modules/exarch-alerts";
import { alertHivesOf } from "./alertHives";
import { useSavedHives, type SavedHive } from "./savedHives";

type AlertsModule = NonNullable<typeof ExarchAlerts>;

async function listenWhenAllowed(alerts: AlertsModule, hives: readonly SavedHive[]): Promise<void> {
  const { granted } = await alerts.requestNotificationPermission();
  if (granted) alerts.startAlerts(alertHivesOf(hives));
  else alerts.stopAlerts();
}

export function useBackgroundAlerts(): void {
  const hives = useSavedHives();

  useEffect(() => {
    if (!ExarchAlerts) return;
    if (hives.length === 0) ExarchAlerts.stopAlerts();
    else listenWhenAllowed(ExarchAlerts, hives).catch(() => undefined);
  }, [hives]);
}
