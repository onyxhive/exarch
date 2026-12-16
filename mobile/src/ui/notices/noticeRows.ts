import type { Notice } from "@/hive/notices";

export type NoticeListRow =
  | { readonly kind: "heading"; readonly key: string; readonly title: string }
  | { readonly kind: "notice"; readonly key: string; readonly notice: Notice };

const NEW_HEADING: NoticeListRow = { kind: "heading", key: "heading:new", title: "New" };
const EARLIER_HEADING: NoticeListRow = { kind: "heading", key: "heading:earlier", title: "Earlier" };

function rowOf(notice: Notice): NoticeListRow {
  return { kind: "notice", key: notice.key, notice };
}

export function withNewKeys(known: ReadonlySet<string>, notices: readonly Notice[]): ReadonlySet<string> {
  const added = notices.filter(({ key, isNew }) => isNew && !known.has(key));
  return added.length === 0 ? known : new Set([...known, ...added.map(({ key }) => key)]);
}

export function noticeRows(notices: readonly Notice[], newKeys: ReadonlySet<string>): NoticeListRow[] {
  const arrived = notices.filter(({ key }) => newKeys.has(key)).map(rowOf);
  const earlier = notices.filter(({ key }) => !newKeys.has(key)).map(rowOf);
  if (arrived.length === 0) return earlier;
  const rest = earlier.length === 0 ? [] : [EARLIER_HEADING, ...earlier];
  return [NEW_HEADING, ...arrived, ...rest];
}

export function noticesIn(rows: readonly NoticeListRow[]): Notice[] {
  return rows.flatMap((row) => (row.kind === "notice" ? [row.notice] : []));
}

export function placeOfNotice(
  { workspaceName, machineName }: Pick<Notice, "workspaceName" | "machineName">,
  hasSeveralMachines: boolean,
): string {
  return [workspaceName, hasSeveralMachines ? machineName : null].filter(Boolean).join(" · ");
}

export function canBeCleared({ reason }: Pick<Notice, "reason">): boolean {
  return reason === "finished" || reason === "failed";
}
