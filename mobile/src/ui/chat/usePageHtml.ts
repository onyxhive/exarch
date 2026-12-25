import { useEffect, useState } from "react";
import { File } from "expo-file-system";

interface PageHtml {
  readonly html: string | null;
  readonly hasFailed: boolean;
}

const UNREAD: PageHtml = { html: null, hasFailed: false };

export function usePageHtml(uri: string): PageHtml {
  const [page, setPage] = useState(UNREAD);

  useEffect(() => {
    let isCurrent = true;
    new File(uri).text().then(
      (html) => isCurrent && setPage({ html, hasFailed: false }),
      () => isCurrent && setPage({ html: null, hasFailed: true }),
    );
    return () => {
      isCurrent = false;
    };
  }, [uri]);

  return page;
}
