import { PERMISSION_MODE_INFO, PERMISSION_MODES, type PermissionMode } from "@desktop/permissionModes";
import type { DropdownOption } from "./Dropdown";

export const PERMISSION_MODE_OPTIONS: DropdownOption<PermissionMode>[] = PERMISSION_MODES.map((mode) => ({
  value: mode,
  label: PERMISSION_MODE_INFO[mode].label,
  description: PERMISSION_MODE_INFO[mode].description,
}));
