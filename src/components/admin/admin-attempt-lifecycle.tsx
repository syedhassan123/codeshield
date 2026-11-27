"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteAdminResultAction } from "@/lib/actions/admin-data";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

export function AdminAttemptLifecyclePanel({
  attemptId,
  hasResult,
}: {
  attemptId: string;
  hasResult: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (!hasResult) return null;

  const runDelete = () => {
    setError("");
    startTransition(async () => {
      const res = await deleteAdminResultAction(attemptId);
      if ("error" in res && res.error) {
        setError(res.error);
        return;
      }
      setDeleteOpen(false);
      router.push("/admin/results");
      router.refresh();
    });
  };

  return (
    <div className="card-soft mb-5 border border-border/80 p-4">
      <h3 className="text-sm font-semibold">Data management</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Proctoring SecurityEvents are retained when a result is deleted. Revoke
        an issued certificate before deleting the result.
      </p>
      {error ? (
        <p className="mt-2 text-xs font-semibold text-danger">{error}</p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="border-danger/40 text-danger"
          disabled={pending}
          onClick={() => setDeleteOpen(true)}
        >
          Delete result
        </Button>
      </div>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete this result?"
        description="The attempt and proctoring evidence remain. The student will no longer see this result until they submit again."
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDeleteOpen(false)}>
            Cancel
          </Button>
          <Button
            className="bg-danger text-white"
            style={{ backgroundImage: "none" }}
            disabled={pending}
            onClick={runDelete}
          >
            {pending ? "Deleting…" : "Delete result"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
