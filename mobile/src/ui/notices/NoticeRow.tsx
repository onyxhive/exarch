import { memo } from "react";
import type { Chat } from "@desktop/types";
import { useHive, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { hiveCacheKey } from "@/hive/deviceCache";
import type { Notice } from "@/hive/notices";
import { prepareChat } from "@/hive/savedTranscripts";
import { useChatDone } from "@/hive/useChatDone";
import { ChatRowContent, doneChangeOf } from "@/ui/home/ChatRow";
import { openChat } from "@/ui/home/links";
import { SwipeRow } from "@/ui/SwipeRow";
import { canBeCleared } from "./noticeRows";

interface NoticeRowProps {
  notice: Notice;
  place: string;
  now: number;
  onClear: () => void;
}

function ConnectedNoticeRow({ notice, place, now, onClear, hive, client }: NoticeRowProps & HiveConnection) {
  const isOnline = useHiveStatus(client) === "online";
  const { markDone } = useChatDone(client);
  const { chat } = notice;
  const canClear = isOnline && canBeCleared(notice);
  const change = doneChangeOf(chat);

  function clear(cleared: Chat) {
    onClear();
    markDone(cleared);
  }

  return (
    <SwipeRow
      itemKey={notice.key}
      action={{ label: change.swipeLabel, icon: change.icon }}
      isEnabled={canClear}
      onSwipe={() => clear(chat)}
    >
      <ChatRowContent
        chat={chat}
        note={place}
        now={now}
        tone={notice.isNew ? "new" : "earlier"}
        tellsStatus
        onTouch={({ id }) => prepareChat(hiveCacheKey(hive), id)}
        onOpen={(opened) => openChat(hive.id, opened)}
        change={canClear ? change : undefined}
        onChange={clear}
      />
    </SwipeRow>
  );
}

export const NoticeRow = memo(function NoticeRow(props: NoticeRowProps) {
  const connection = useHive(props.notice.hiveId);
  return connection && <ConnectedNoticeRow {...props} {...connection} />;
});
