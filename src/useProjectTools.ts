import { desktopApi } from "./gitApi";
import { useLoaded } from "./useLoaded";

const EDITORS_KEY = "editors";

export function useEditors() {
  return useLoaded(EDITORS_KEY, desktopApi.editors);
}
