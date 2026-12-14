import { useEffect, useState } from "react";
import { api } from "./api";
import type { UsageCosts, WindowSpend } from "./usageCosts";

export function useUsageCosts(isOpen: boolean): Map<string, WindowSpend> {
  const [costs, setCosts] = useState<UsageCosts | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let isCurrent = true;
    api.usageCosts().then(
      (loaded) => isCurrent && setCosts(loaded),
      () => isCurrent && setCosts(null),
    );
    return () => {
      isCurrent = false;
    };
  }, [isOpen]);

  return new Map((costs?.accounts ?? []).map((account) => [account.command, account]));
}
