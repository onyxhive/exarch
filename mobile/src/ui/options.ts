import { FALLBACK_EFFORTS } from "@desktop/agentOptions";
import { PERMISSION_MODE_INFO, PERMISSION_MODES, type PermissionMode } from "@desktop/permissionModes";
import type { DropdownOption } from "./Dropdown";

export const EFFORT_OPTIONS: DropdownOption<string>[] = FALLBACK_EFFORTS.map((effort) => ({
  value: effort,
  label: effort,
}));

export const PERMISSION_MODE_OPTIONS: DropdownOption<PermissionMode>[] = PERMISSION_MODES.map((mode) => ({
  value: mode,
  label: PERMISSION_MODE_INFO[mode].label,
  description: PERMISSION_MODE_INFO[mode].description,
}));
