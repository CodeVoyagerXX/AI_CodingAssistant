import { AuthenticatedWorkspace } from "@/components/authenticated-workspace";
import { RagWorkspace } from "@/components/documents/rag-workspace";

export default function DocumentsPage() {
  return (
    <AuthenticatedWorkspace activePath="/documents">
      <RagWorkspace />
    </AuthenticatedWorkspace>
  );
}
