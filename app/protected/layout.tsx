import { AuthenticatedWorkspace } from "@/components/authenticated-workspace";

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthenticatedWorkspace activePath="/protected" requireAdmin>
      {children}
    </AuthenticatedWorkspace>
  );
}
