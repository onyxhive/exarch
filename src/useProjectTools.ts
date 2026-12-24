import { desktopApi } from "./gitApi";
import { isOnThisMac } from "./machines";
import { useLoaded } from "./useLoaded";

const EDITORS_KEY = "editors";

export function useEditors() {
  return useLoaded(isOnThisMac() ? EDITORS_KEY : null, desktopApi.editors);
}
