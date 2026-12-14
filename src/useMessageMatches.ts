import { useEffect, useState } from "react";
import { api } from "./api";

const SEARCH_DELAY_MS = 250;
const SEARCH_LIMIT = 50;
const MAX_SEARCH_CHARS = 200;
const NO_MATCHES: ReadonlySet<string> = new Set();

export function useMessageMatches(query: string, workspaceId: string): ReadonlySet<string> {
  const text = query.trim().slice(0, MAX_SEARCH_CHARS);
  const [matches, setMatches] = useState(NO_MATCHES);

  useEffect(() => {
    if (text === "") {
      setMatches(NO_MATCHES);
      return;
    }
    let isCurrent = true;
    const timer = setTimeout(() => {
      api
        .searchChats(text, workspaceId, SEARCH_LIMIT)
        .then((page) => isCurrent && setMatches(new Set(page.hits.map((hit) => hit.chat.id))))
        .catch(() => isCurrent && setMatches(NO_MATCHES));
    }, SEARCH_DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [text, workspaceId]);

  return matches;
}
