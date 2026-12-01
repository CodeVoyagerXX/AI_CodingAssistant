import { AuthenticatedWorkspace } from "@/components/authenticated-workspace";
import { ChatWorkspace } from "@/components/chat/chat-workspace";

export default function ChatPage() {
  return (
    <AuthenticatedWorkspace activePath="/chat">
      <ChatWorkspace />
    </AuthenticatedWorkspace>
  );
}
