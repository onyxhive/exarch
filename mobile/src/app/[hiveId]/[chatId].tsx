import { useLocalSearchParams } from "expo-router";
import { ChatView } from "@/ui/chat/ChatView";
import { HiveGate } from "@/ui/HiveGate";
import { SlideAway } from "@/ui/SlideAway";

export default function ChatScreen() {
  const { chatId, lineId } = useLocalSearchParams<{ chatId: string; lineId?: string }>();
  return (
    <SlideAway>
      <HiveGate render={(connection) => <ChatView key={`${chatId}:${lineId ?? ""}`} {...connection} />} />
    </SlideAway>
  );
}
