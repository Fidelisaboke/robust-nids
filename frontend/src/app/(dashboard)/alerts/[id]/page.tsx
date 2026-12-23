import { DEMO_MODE } from "@/demo/config";
import alerts from "@/demo/fixtures/alerts.json";
import AlertDetailPage from "./AlertDetail";

// The static demo needs every page listed at build time
export function generateStaticParams() {
  return DEMO_MODE ? alerts.map(({ id }) => ({ id: String(id) })) : [];
}

export default function Page() {
  return <AlertDetailPage />;
}
