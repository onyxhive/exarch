const SIDEBAR_KEY_SCOPE = 'aside[aria-label="Chats"], [data-sidebar-peek]';

export function isSidebarKey(event: KeyboardEvent): boolean {
  return event.target instanceof Element && event.target.closest(SIDEBAR_KEY_SCOPE) !== null;
}

export function isRowShortcut(key: string, metaKey: boolean): boolean {
  return (key === "Enter" && metaKey) || key === "Escape" || /^[1-9]$/.test(key);
}
