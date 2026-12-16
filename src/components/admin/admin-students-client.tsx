"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { UserPlus } from "lucide-react";
import { listAdminStudentsAction } from "@/lib/actions/admin";
import { deactivateStudentAction } from "@/lib/actions/admin-data";
import { resetStudentIdentityAction } from "@/lib/actions/identity";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { initials } from "@/lib/utils";

type StudentRow = {
  id: string;
  name: string;
  email: string;
  course: string;
  assessments: number;
  avgScore: number | null;
  violations: number;
  status: string;
  identityEnrolled: boolean;
};

export function AdminStudentsClient({
  listRevision = 0,
}: {
  listRevision?: number;
}) {
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [pending, startTransition] = useTransition();
  const [deactivateId, setDeactivateId] = useState<string | null>(null);
  const [resetId, setResetId] = useState<string | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const loadRef = useRef<(nextPage?: number) => void>(() => undefined);

  const load = (nextPage = page) => {
    setError("");
    startTransition(async () => {
      const result = await listAdminStudentsAction({
        search,
        status,
        page: nextPage,
        pageSize: 20,
      });
      if ("error" in result && result.error) {
        setError(result.error);
        setLoaded(true);
        return;
      }
      if ("students" in result) {
        setRows(result.students);
        setPage(result.page);
        setPageCount(result.pageCount);
        setTotal(result.total);
      }
      setLoaded(true);
    });
  };

  loadRef.current = load;

  useEffect(() => {
    loadRef.current(1);
  }, [listRevision]);

  useEffect(() => {
    const refresh = () => loadRef.current(pageRef.current);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const deactivate = () => {
    if (!deactivateId) return;
    startTransition(async () => {
      const result = await deactivateStudentAction({ id: deactivateId });
      if ("error" in result && result.error) {
        setError(result.error);
        return;
      }
      setRows((prev) =>
        prev.map((row) =>
          row.id === deactivateId ? { ...row, status: "suspended" } : row,
        ),
      );
      setDeactivateId(null);
    });
  };

  const resetIdentity = () => {
    if (!resetId) return;
    startTransition(async () => {
      const result = await resetStudentIdentityAction({ id: resetId });
      if ("error" in result && result.error) {
        setError(result.error);
        return;
      }
      setRows((prev) =>
        prev.map((row) =>
          row.id === resetId ? { ...row, identityEnrolled: false } : row,
        ),
      );
      setResetId(null);
    });
  };

  return (
    <div>
      <PageHeader
        title="Students"
        description={`${total} student${total === 1 ? "" : "s"} enrolled`}
        actions={
          <Button size="sm">
            <UserPlus className="w-4 h-4" /> Invite Student
          </Button>
        }
      />

      <div className="card-soft p-4 mb-4 grid md:grid-cols-3 gap-3">
        <Input
          placeholder="Search name, email, or course…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="pending">Pending</option>
          <option value="suspended">Suspended</option>
        </select>
        <Button size="sm" onClick={() => load(1)} disabled={pending}>
          {pending ? "Loading…" : "Apply filters"}
        </Button>
      </div>

      <div className="card-soft overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold border-b border-border">
              <th className="text-left py-3 px-4">Student</th>
              <th className="text-left py-3 px-4">Course</th>
              <th className="text-left py-3 px-4">Assessments</th>
              <th className="text-left py-3 px-4">Avg Score</th>
              <th className="text-left py-3 px-4">Violations</th>
              <th className="text-left py-3 px-4">Status</th>
              <th className="text-left py-3 px-4">Identity enrolled</th>
              <th className="text-right py-3 px-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((student) => (
              <tr
                key={student.id}
                className="border-b border-border last:border-0 hover:bg-muted/30"
              >
                <td className="py-3 px-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full gradient-primary text-white text-xs font-bold flex items-center justify-center">
                      {initials(student.name)}
                    </div>
                    <div>
                      <div className="font-medium">{student.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {student.email}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="py-3 px-4">{student.course}</td>
                <td className="py-3 px-4">{student.assessments}</td>
                <td className="py-3 px-4">
                  {student.avgScore == null ? "—" : `${student.avgScore} %`}
                </td>
                <td className="py-3 px-4">
                  {student.violations === 0 ? "Clean" : student.violations}
                </td>
                <td className="py-3 px-4 capitalize">{student.status}</td>
                <td className="py-3 px-4">
                  {student.identityEnrolled ? "Yes" : "No"}
                </td>
                <td className="py-3 px-4 text-right">
                  <div className="flex justify-end gap-2">
                    {student.identityEnrolled && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => setResetId(student.id)}
                      >
                        Reset identity
                      </Button>
                    )}
                  {student.status === "suspended" ? (
                    <span className="text-xs text-muted-foreground">Deactivated</span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-danger/40 text-danger"
                      disabled={pending}
                      onClick={() => setDeactivateId(student.id)}
                    >
                      Deactivate Student
                    </Button>
                  )}
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-muted-foreground">
                  {loaded ? "No students match your filters." : "Loading students…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pageCount > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm">
          <span className="text-muted-foreground">
            Page {page} of {pageCount}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || pending}
              onClick={() => load(page - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pageCount || pending}
              onClick={() => load(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {error && <p className="text-sm font-medium text-danger mt-4">{error}</p>}

      <Modal
        open={Boolean(deactivateId)}
        onClose={() => setDeactivateId(null)}
        title="Deactivate Student?"
        description="The student will not be able to sign in. Attempts, results, interviews, and certificates stay in place. This is not a delete."
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDeactivateId(null)} disabled={pending}>
            Cancel
          </Button>
          <Button
            className="bg-danger text-white"
            style={{ backgroundImage: "none" }}
            disabled={pending}
            onClick={deactivate}
          >
            {pending ? "Deactivating…" : "Deactivate Student"}
          </Button>
        </div>
      </Modal>

      <Modal
        open={Boolean(resetId)}
        onClose={() => setResetId(null)}
        title="Reset identity enrollment?"
        description="This removes the stored profile photo and face template. The student must enroll again before starting an assessment. It does not suspend the account or show the photo."
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setResetId(null)} disabled={pending}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={resetIdentity}>
            {pending ? "Resetting…" : "Reset identity"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
