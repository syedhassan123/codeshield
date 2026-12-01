"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { CalendarPlus, Pencil, Play, Trash2, XCircle } from "lucide-react";
import { getInterviewRecordingPlaybackAction } from "@/lib/actions/interview-recording";
import {
  cancelInterviewAction,
  createInterviewAction,
  updateInterviewAction,
} from "@/lib/actions/interviews-admin";
import {
  deleteScheduledInterviewAdminAction,
  resetInterviewEvaluationAdminAction,
} from "@/lib/actions/admin-data";
import { DEFAULT_INTERVIEW_QUESTION_GUIDES } from "@/lib/interview/default-question-guides";
import type {
  AdminInterviewerPanelItem,
  AssignableUser,
  SerializedAdminInterview,
} from "@/lib/admin/interviews";
import { INTERVIEW_TYPES, type InterviewType } from "@/types/interview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { initials } from "@/lib/utils";

const emptyForm = {
  candidateId: "",
  interviewerId: "",
  title: "",
  type: "Coding" as InterviewType,
  scheduledAt: "",
  durationMin: 60,
  meetingUrl: "",
  questionGuideText: "",
};

export function AdminInterviewsClient({
  initialInterviews,
  students,
  interviewers,
  panel,
}: {
  initialInterviews: SerializedAdminInterview[];
  students: AssignableUser[];
  interviewers: AssignableUser[];
  panel: AdminInterviewerPanelItem[];
}) {
  const [interviews, setInterviews] = useState(initialInterviews);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [playbackUrl, setPlaybackUrl] = useState("");
  const [playbackOpen, setPlaybackOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [resetEvalId, setResetEvalId] = useState<string | null>(null);

  useEffect(() => {
    setInterviews(initialInterviews);
  }, [initialInterviews]);

  const editing = useMemo(
    () => interviews.find((item) => item.id === editId) ?? null,
    [editId, interviews],
  );

  const openCreate = () => {
    setEditId(null);
    setForm(emptyForm);
    setError("");
    setOpen(true);
  };

  const openEdit = (item: SerializedAdminInterview) => {
    setEditId(item.id);
    setForm({
      candidateId: item.candidateId,
      interviewerId: item.interviewerId,
      title: item.title,
      type: item.type,
      scheduledAt: item.scheduledAtInput,
      durationMin: item.durationMin,
      meetingUrl: item.meetingUrl ?? "",
      questionGuideText: (item.questionGuide ?? []).join("\n"),
    });
    setError("");
    setOpen(true);
  };

  const save = () => {
    setError("");
    startTransition(async () => {
      const payload = {
        ...form,
        meetingUrl: form.meetingUrl || null,
        questionGuide: form.questionGuideText,
      };

      const result = editId
        ? await updateInterviewAction(
            editing?.status === "completed"
              ? {
                  interviewId: editId,
                  title: form.title,
                  meetingUrl: form.meetingUrl || null,
                  questionGuide: form.questionGuideText,
                }
              : { interviewId: editId, ...payload },
          )
        : await createInterviewAction(payload);

      if ("error" in result && result.error) {
        setError(result.error);
        return;
      }

      if ("interview" in result && result.interview) {
        setInterviews((prev) => {
          const next = editId
            ? prev.map((item) =>
                item.id === result.interview!.id ? result.interview! : item,
              )
            : [result.interview!, ...prev];
          return next.sort((a, b) =>
            `${b.formattedDate} ${b.formattedTime}`.localeCompare(
              `${a.formattedDate} ${a.formattedTime}`,
            ),
          );
        });
        setOpen(false);
        setEditId(null);
        setForm(emptyForm);
      }
    });
  };

  const cancelInterview = (item: SerializedAdminInterview) => {
    if (!confirm(`Cancel interview for ${item.candidateName}?`)) return;
    startTransition(async () => {
      const result = await cancelInterviewAction({ interviewId: item.id });
      if ("error" in result && result.error) {
        alert(result.error);
        return;
      }
      if ("interview" in result && result.interview) {
        setInterviews((prev) =>
          prev.map((row) => (row.id === item.id ? result.interview! : row)),
        );
      }
    });
  };

  return (
    <div>
      <PageHeader
        title="Interviews"
        description="Schedule and assign interviews to your panel."
        actions={
          <Button size="sm" onClick={openCreate}>
            <CalendarPlus className="w-4 h-4" /> Schedule Interview
          </Button>
        }
      />

      <div className="card-soft p-5 mb-6 overflow-x-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display font-bold">Scheduled Interviews</h3>
          <span className="text-sm font-semibold">{interviews.length}</span>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold border-b border-border">
              <th className="text-left py-3 px-2">Candidate</th>
              <th className="text-left py-3 px-2">Role</th>
              <th className="text-left py-3 px-2">Interviewer</th>
              <th className="text-left py-3 px-2">Date</th>
              <th className="text-left py-3 px-2">Type</th>
              <th className="text-left py-3 px-2">Status</th>
              <th className="text-left py-3 px-2" />
            </tr>
          </thead>
          <tbody>
            {interviews.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted-foreground">
                  No interviews scheduled yet.
                </td>
              </tr>
            ) : (
              interviews.map((item) => (
                <tr
                  key={item.id}
                  className="border-b border-border last:border-0 hover:bg-muted/30"
                >
                  <td className="py-3 px-2 font-medium">{item.candidateName}</td>
                  <td className="py-3 px-2">{item.title}</td>
                  <td className="py-3 px-2">{item.interviewerName}</td>
                  <td className="py-3 px-2">
                    {item.formattedDate} · {item.formattedTime}
                  </td>
                  <td className="py-3 px-2">{item.type}</td>
                  <td className="py-3 px-2">
                    <div>{item.displayStatus}</div>
                    {item.evaluation ? (
                      <div className="mt-1 max-w-[16rem] text-[11px] leading-snug text-muted-foreground">
                        <div className="font-semibold text-foreground">Evaluation</div>
                        <div>Score: {item.evaluation.score} / 100</div>
                        <div className="break-words">
                          Notes:{" "}
                          {item.evaluation.notes.trim()
                            ? item.evaluation.notes
                            : "No notes"}
                        </div>
                      </div>
                    ) : null}
                  </td>
                  <td className="py-3 px-2 text-right whitespace-nowrap">
                    {item.hasReadyRecording ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mr-2"
                        onClick={() => {
                          startTransition(async () => {
                            const result =
                              await getInterviewRecordingPlaybackAction(item.id);
                            if (
                              "playbackUrl" in result &&
                              result.playbackUrl
                            ) {
                              setPlaybackUrl(result.playbackUrl);
                              setPlaybackOpen(true);
                            }
                          });
                        }}
                        disabled={pending}
                      >
                        <Play className="w-3.5 h-3.5" />
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      className="mr-2"
                      onClick={() => openEdit(item)}
                      disabled={pending || item.status === "cancelled"}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    {(item.status === "scheduled" || item.status === "cancelled") &&
                    !item.hasEvaluation ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mr-2 border-danger/40 text-danger"
                        disabled={pending}
                        onClick={() => setDeleteId(item.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    ) : null}
                    {item.hasEvaluation ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mr-2 border-danger/40 text-danger"
                        disabled={pending}
                        onClick={() => setResetEvalId(item.id)}
                      >
                        Reset evaluation
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => cancelInterview(item)}
                      disabled={
                        pending ||
                        item.status === "cancelled" ||
                        item.status === "completed"
                      }
                    >
                      <XCircle className="w-3.5 h-3.5" />
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <h3 className="font-display font-bold mb-4">Interview Panel</h3>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {panel.length === 0 ? (
          <div className="card-soft p-6 text-sm text-muted-foreground">
            No interviewers with assigned interviews yet.
          </div>
        ) : (
          panel.map((p) => (
            <div key={p.id} className="card-soft p-4 flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-primary-soft text-primary flex items-center justify-center text-sm font-bold">
                {p.initials || initials(p.name)}
              </div>
              <div>
                <div className="font-semibold text-sm">{p.name}</div>
                <div className="text-[11px] text-muted-foreground">
                  Interviewer
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {p.interviewCount} interviews
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editId ? "Edit Interview" : "Schedule Interview"}
        description="Assign a candidate and interviewer for this session."
      >
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="candidateId">Candidate</Label>
            <select
              id="candidateId"
              className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
              value={form.candidateId}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, candidateId: e.target.value }))
              }
              disabled={pending || Boolean(editing?.hasEvaluation)}
            >
              <option value="">Select student</option>
              {students.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.name} · {student.course}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="interviewerId">Interviewer</Label>
            <select
              id="interviewerId"
              className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
              value={form.interviewerId}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, interviewerId: e.target.value }))
              }
              disabled={pending || Boolean(editing?.hasEvaluation)}
            >
              <option value="">Select interviewer</option>
              {interviewers.map((interviewer) => (
                <option key={interviewer.id} value={interviewer.id}>
                  {interviewer.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="title">Role / Title</Label>
            <Input
              id="title"
              value={form.title}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, title: e.target.value }))
              }
              disabled={pending}
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="type">Type</Label>
              <select
                id="type"
                className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
                value={form.type}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    type: e.target.value as InterviewType,
                  }))
                }
                disabled={pending || editing?.status === "completed"}
              >
                {INTERVIEW_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="durationMin">Duration (min)</Label>
              <Input
                id="durationMin"
                type="number"
                min={1}
                max={480}
                value={form.durationMin}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    durationMin: Number(e.target.value),
                  }))
                }
                disabled={pending || editing?.status === "completed"}
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="scheduledAt">Scheduled date/time</Label>
            <Input
              id="scheduledAt"
              type="datetime-local"
              value={form.scheduledAt}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, scheduledAt: e.target.value }))
              }
              disabled={
                pending ||
                editing?.status === "completed" ||
                editing?.status === "in_progress"
              }
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="questionGuideText">
              Interview question guide (one per line)
            </Label>
            <p className="text-[11px] text-muted-foreground">
              {form.questionGuideText.trim()
                ? "Saved with this interview. The live room does not use a shared fallback."
                : "No interview questions are assigned yet. Add lines below or apply the type defaults, then save."}
            </p>
            <textarea
              id="questionGuideText"
              className="min-h-[120px] w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              value={form.questionGuideText}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  questionGuideText: e.target.value,
                }))
              }
              disabled={pending}
              placeholder="One question per line."
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  questionGuideText: DEFAULT_INTERVIEW_QUESTION_GUIDES[
                    prev.type
                  ].join("\n"),
                }))
              }
            >
              Apply type defaults
            </Button>
          </div>

          {/* Meeting URL is stored but unused. Live interviews join through the in-app lobby.
          <div className="grid gap-2">
            <Label htmlFor="meetingUrl">Meeting URL (optional)</Label>
            <Input
              id="meetingUrl"
              value={form.meetingUrl}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, meetingUrl: e.target.value }))
              }
              disabled={pending}
              placeholder="https://..."
            />
          </div>
          */}

          {error && <p className="text-sm text-danger">{error}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={save} disabled={pending}>
              {pending ? "Saving…" : editId ? "Save Changes" : "Schedule Interview"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={playbackOpen}
        onClose={() => {
          setPlaybackOpen(false);
          setPlaybackUrl("");
        }}
        title="Interview recording"
      >
        {playbackUrl ? (
          <video
            className="w-full rounded-xl bg-black"
            src={playbackUrl}
            controls
            preload="metadata"
          />
        ) : (
          <p className="text-sm text-muted-foreground">Recording is not available.</p>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        title="Delete this interview?"
        description="Only scheduled or cancelled interviews without an evaluation can be deleted. This removes the interview record."
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDeleteId(null)} disabled={pending}>
            Cancel
          </Button>
          <Button
            className="bg-danger text-white"
            style={{ backgroundImage: "none" }}
            disabled={pending}
            onClick={() => {
              if (!deleteId) return;
              startTransition(async () => {
                const result = await deleteScheduledInterviewAdminAction(deleteId);
                if ("error" in result && result.error) {
                  setError(result.error);
                  return;
                }
                setInterviews((prev) => prev.filter((row) => row.id !== deleteId));
                setDeleteId(null);
              });
            }}
          >
            {pending ? "Deleting…" : "Delete interview"}
          </Button>
        </div>
      </Modal>

      <Modal
        open={Boolean(resetEvalId)}
        onClose={() => setResetEvalId(null)}
        title="Reset this evaluation?"
        description="The submitted score and evaluation notes are removed. The interview stays. The assigned interviewer can submit a new evaluation."
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setResetEvalId(null)} disabled={pending}>
            Cancel
          </Button>
          <Button
            className="bg-danger text-white"
            style={{ backgroundImage: "none" }}
            disabled={pending}
            onClick={() => {
              if (!resetEvalId) return;
              startTransition(async () => {
                const result = await resetInterviewEvaluationAdminAction(resetEvalId);
                if ("error" in result && result.error) {
                  setError(result.error);
                  return;
                }
                setInterviews((prev) =>
                  prev.map((row) =>
                    row.id === resetEvalId
                      ? { ...row, hasEvaluation: false, evaluation: null }
                      : row,
                  ),
                );
                setResetEvalId(null);
              });
            }}
          >
            {pending ? "Resetting…" : "Reset evaluation"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
