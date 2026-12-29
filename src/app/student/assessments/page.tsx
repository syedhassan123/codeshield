import Link from "next/link";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { createServerOp } from "@/lib/debug";
import { requirePageRole } from "@/lib/safe-auth";
import {
  displayDifficulty,
  displayType,
  serializeAssessment,
} from "@/lib/serializers";
import { studentAssessmentCardState } from "@/lib/student/assessment-state";
import { Assessment } from "@/models/Assessment";
import { Attempt } from "@/models/Attempt";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";

export default async function StudentAssessmentsPage() {
  const op = createServerOp({
    domain: "ASSESSMENT",
    operation: "STUDENT_PAGE_LIST",
    source: "SERVER-COMPONENT",
  });

  const session = await requirePageRole(["student"]);
  op.auth(session.user);
  await connectDB();

  const studentId = new mongoose.Types.ObjectId(session.user.id);
  const docs = await op.runMongo("fetching published assessments for student", () =>
    Assessment.find({
      status: { $in: ["published", "scheduled"] },
      $or: [
        { visibility: "all" },
        { visibility: "assigned", assignedStudentIds: studentId },
      ],
    }).sort({ publishedAt: -1, updatedAt: -1 }),
  );

  const attempts = await Attempt.find({ studentId })
    .select("_id assessmentId status submittedAt startedAt")
    .sort({ startedAt: -1 });

  const attemptsByAssessment = new Map<string, typeof attempts>();
  for (const attempt of attempts) {
    const key = attempt.assessmentId.toString();
    const list = attemptsByAssessment.get(key) ?? [];
    list.push(attempt);
    attemptsByAssessment.set(key, list);
  }

  const sessionUser = session.user;
  op.allowed({ action: "list_published_assessments", role: sessionUser.role });

  const assessments = docs.map((doc) => {
    const serialized = serializeAssessment(doc, {
      questionCount: doc.questionIds?.length ?? 0,
    });
    const list = attemptsByAssessment.get(doc._id.toString()) ?? [];
    const inProgress = list.find((attempt) => attempt.status === "in_progress");
    const latestClosed = list.find(
      (attempt) =>
        attempt.status === "submitted" || attempt.status === "expired",
    );
    const attemptStatus = inProgress
      ? ("in_progress" as const)
      : latestClosed
        ? ("completed" as const)
        : ("not_started" as const);

    return {
      ...serialized,
      card: studentAssessmentCardState({
        assessmentId: serialized.id,
        assessmentStatus: serialized.status,
        scheduledAt: serialized.scheduledAt,
        attemptStatus,
        inProgressAttemptId: inProgress?._id.toString(),
        latestResultAttemptId: latestClosed?._id.toString(),
      }),
    };
  });

  op.respond({ assessments });

  return (
    <div>
      <PageHeader
        title="Assessments"
        description="Pick an assessment to begin."
      />
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {assessments.map((a) => (
          <div key={a.id} className="card-soft p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold px-2 py-1 rounded-lg bg-primary-soft text-primary">
                {displayDifficulty(a.difficulty)}
              </span>
              <span className="text-xs text-muted-foreground">{a.category}</span>
            </div>
            <h3 className="font-display font-bold text-lg">{a.title}</h3>
            {a.description && (
              <p className="text-sm text-muted-foreground mt-2 line-clamp-2">
                {a.description}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground mt-2 mb-1">
              {displayType(a.type)} · {a.durationMin} m · {a.questionCount}{" "}
              questions · {a.totalMarks} marks
            </p>
            <p
              className={`text-[11px] font-semibold mb-4 ${
                a.card.kind === "completed"
                  ? "text-success"
                  : a.card.kind === "unavailable"
                    ? "text-muted-foreground"
                    : "text-success"
              }`}
            >
              {a.card.badge}
            </p>
            {a.card.href && a.card.cta ? (
              <Button asChild className="mt-auto" size="sm">
                <Link href={a.card.href}>{a.card.cta}</Link>
              </Button>
            ) : (
              <p className="mt-auto text-xs text-muted-foreground">
                {a.card.kind === "scheduled"
                  ? "This assessment has not started yet."
                  : "This assessment is not available."}
              </p>
            )}
          </div>
        ))}
        {!assessments.length && (
          <div className="card-soft p-8 text-center text-muted-foreground md:col-span-2 xl:col-span-3">
            No published assessments available right now.
          </div>
        )}
      </div>
    </div>
  );
}
