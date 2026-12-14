import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import { SCHEDULES_UPDATED, type Schedule } from "./schedules";

export function useSchedules() {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const reload = () => void api.listSchedules().then(setSchedules, (failure) => setError(String(failure)));
    reload();
    const subscription = listen(SCHEDULES_UPDATED, reload);
    return () => void subscription.then((unlisten) => unlisten());
  }, []);

  return { schedules, error, setError };
}
