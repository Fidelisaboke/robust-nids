import { DEMO_MODE } from "@/demo/config";
import { demoUsers } from "@/demo/users";
import UserDetailPage from "./UserDetail";

// The static demo needs every page listed at build time
export function generateStaticParams() {
  return DEMO_MODE ? demoUsers.map(({ id }) => ({ id: String(id) })) : [];
}

export default function Page() {
  return <UserDetailPage />;
}
