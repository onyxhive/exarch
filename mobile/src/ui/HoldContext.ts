import { createContext } from "react";

export const HoldContext = createContext<(() => void) | undefined>(undefined);
