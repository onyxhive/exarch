import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSearchPage, searchTextOf, withNextPage, type ChatSearchPage } from "./chatSearch";
import type { HiveClient } from "./client";
import { errorMessage } from "./connections";

export const SEARCH_DELAY_MS = 300;

export interface ChatSearchResults {
  readonly text: string;
  readonly page: ChatSearchPage | null;
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly loadMore: () => void;
}

export function useChatSearch(client: HiveClient, query: string, isOnline: boolean): ChatSearchResults {
  const text = searchTextOf(query);
  const [page, setPage] = useState<ChatSearchPage | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const request = useCallback((fetchPage: () => Promise<ChatSearchPage>, show: (fetched: ChatSearchPage) => void) => {
    const current = generation.current;
    const isCurrent = () => current === generation.current;
    setIsLoading(true);
    setError(null);
    fetchPage()
      .then((fetched) => isCurrent() && show(fetched))
      .catch((failure: unknown) => isCurrent() && setError(errorMessage(failure)))
      .finally(() => isCurrent() && setIsLoading(false));
  }, []);

  useEffect(() => {
    generation.current += 1;
    setError(null);
    setIsLoading(text !== "");
    if (text === "") {
      setPage(null);
      return;
    }
    const timer = setTimeout(() => request(() => fetchSearchPage(client, text), setPage), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [client, text, isOnline, request]);

  const loadMore = useCallback(() => {
    const cursor = page?.nextCursor;
    if (!cursor || isLoading) return;
    request(
      () => fetchSearchPage(client, text, cursor),
      (next) => setPage((shown) => shown && withNextPage(shown, next)),
    );
  }, [client, text, page, isLoading, request]);

  return { text, page, isLoading, error, loadMore };
}
