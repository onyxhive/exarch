import { HiveGate } from "@/ui/HiveGate";
import { NewChatView } from "@/ui/chat/NewChatView";

export default function NewChatScreen() {
  return <HiveGate render={(connection) => <NewChatView connection={connection} />} />;
}
