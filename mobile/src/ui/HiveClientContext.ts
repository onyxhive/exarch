import { createContext } from "react";
import type { HiveClient } from "@/hive/client";

export const HiveClientContext = createContext<HiveClient | null>(null);
