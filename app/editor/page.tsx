import { AuthenticatedWorkspace } from "@/components/authenticated-workspace";
import { CodeEditorWorkspace } from "@/components/editor/code-editor-workspace";

export default function EditorPage() {
  return (
    <AuthenticatedWorkspace activePath="/editor">
      <CodeEditorWorkspace />
    </AuthenticatedWorkspace>
  );
}
