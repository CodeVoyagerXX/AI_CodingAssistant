import { AlertsWorkspace } from "@/components/alerts/alerts-workspace";
import { AuthenticatedWorkspace } from "@/components/authenticated-workspace";

export default function AlertsPage() {
  return (
    <AuthenticatedWorkspace activePath="/alerts" requireAdmin>
      <AlertsWorkspace />
    </AuthenticatedWorkspace>
  );
}
