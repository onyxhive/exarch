import { useLocalSearchParams } from "expo-router";
import { ChatView } from "@/ui/chat/ChatView";
import { HiveGate } from "@/ui/HiveGate";

export default function ChatScreen() {
  const { chatId, lineId } = useLocalSearchParams<{ chatId: string; lineId?: string }>();
  return <HiveGate render={(connection) => <ChatView key={`${chatId}:${lineId ?? ""}`} {...connection} />} />;
}
