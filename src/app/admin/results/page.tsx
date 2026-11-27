import { AdminResultsClient } from "@/components/admin/admin-results-client";
import { requirePageRole } from "@/lib/safe-auth";

export const dynamic = "force-dynamic";

export default async function AdminResultsPage() {
  await requirePageRole(["admin"]);
  return <AdminResultsClient listRevision={Date.now()} />;
}

