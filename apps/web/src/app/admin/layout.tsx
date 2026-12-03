// The whole admin is per-user and dynamic: let its routes block on the session check.
export const instant = false;

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
