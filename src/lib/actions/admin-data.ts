"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { z } from "zod";
import {
  deleteAttemptForAdmin,
  deleteResultForAttempt,
} from "@/lib/admin/data-lifecycle";
import { ActionError, requireAdmin } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { createServerOp } from "@/lib/debug";
import { isValidObjectId } from "@/lib/interviewer/queries";
import { Assessment } from "@/models/Assessment";
import { Interview } from "@/models/Interview";
import { InterviewEvaluation } from "@/models/InterviewEvaluation";
import { User } from "@/models/User";

function toError(error: unknown) {
  if (error instanceof ActionError) {
    return { error: error.message };
  }
  if (error instanceof z.ZodError) {
    return { error: error.issues[0]?.message || "Invalid input." };
  }
  return { error: "Request failed." };
}

const idSchema = z.object({
  id: z.string().min(1),
});

function revalidateAfterAttemptChange(attemptId: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/results");
  revalidatePath(`/admin/results/${attemptId}`);
  revalidatePath("/admin/analytics");
  revalidatePath("/admin/reports");
  revalidatePath("/admin/monitoring");
  revalidatePath("/admin/certificates");
  revalidatePath("/student");
  revalidatePath("/student/results");
  revalidatePath("/student/assessments");
  revalidatePath("/student/certificates");
  revalidatePath(`/student/exam/result/${attemptId}`);
}

export async function deleteAdminResultAction(attemptId: string) {
  const op = createServerOp({
    domain: "GRADING",
    operation: "DELETE_RESULT",
    source: "SERVER-ACTION",
    resourceId: attemptId,
  });

  try {
    const session = await requireAdmin();
    op.auth(session.user);
    await connectDB();
    const outcome = await deleteResultForAttempt(attemptId);
    revalidateAfterAttemptChange(attemptId);
    return op.respond({ success: true, ...outcome });
  } catch (error) {
    op.fail(error, { resourceId: attemptId });
    return toError(error);
  }
}

export async function deleteAttemptAdminAction(attemptId: string) {
  const op = createServerOp({
    domain: "ATTEMPT",
    operation: "ADMIN_ATTEMPT_DELETE",
    source: "SERVER-ACTION",
    resourceId: attemptId,
  });

  try {
    const session = await requireAdmin();
    op.auth(session.user);
    await connectDB();
    const outcome = await deleteAttemptForAdmin(attemptId);
    revalidateAfterAttemptChange(attemptId);
    return op.respond({ success: true, ...outcome });
  } catch (error) {
    op.fail(error, { resourceId: attemptId });
    return toError(error);
  }
}

export async function archiveAssessmentAction(assessmentId: string) {
  const op = createServerOp({
    domain: "GRADING",
    operation: "ARCHIVE_ASSESSMENT",
    source: "SERVER-ACTION",
    resourceId: assessmentId,
  });

  try {
    const session = await requireAdmin();
    op.auth(session.user);
    await connectDB();
    const doc = await Assessment.findById(assessmentId);
    if (!doc) throw new ActionError("Assessment not found.");
    doc.status = "draft";
    await doc.save();
    revalidatePath("/admin/assessments");
    revalidatePath(`/admin/assessments/${assessmentId}`);
    revalidatePath("/student/assessments");
    revalidatePath("/student");
    revalidatePath("/admin");
    return op.respond({ success: true });
  } catch (error) {
    op.fail(error, { resourceId: assessmentId });
    return toError(error);
  }
}

export async function deactivateStudentAction(raw: unknown) {
  const op = createServerOp({
    domain: "GRADING",
    operation: "DEACTIVATE_STUDENT",
    source: "SERVER-ACTION",
  });

  try {
    const session = await requireAdmin();
    op.auth(session.user);
    const { id } = idSchema.parse(raw);
    await connectDB();
    const user = await User.findOne({ _id: id, role: "student" });
    if (!user) throw new ActionError("Student not found.");
    user.status = "suspended";
    await user.save();
    revalidatePath("/admin/students");
    revalidatePath("/student");
    return op.respond({ success: true });
  } catch (error) {
    return toError(error);
  }
}

export async function deleteScheduledInterviewAdminAction(interviewId: string) {
  const op = createServerOp({
    domain: "GRADING",
    operation: "DELETE_INTERVIEW",
    source: "SERVER-ACTION",
    resourceId: interviewId,
  });

  try {
    const session = await requireAdmin();
    op.auth(session.user);
    if (!isValidObjectId(interviewId)) {
      throw new ActionError("Interview not found.");
    }
    await connectDB();
    const interview = await Interview.findById(interviewId);
    if (!interview) throw new ActionError("Interview not found.");
    if (interview.status !== "scheduled" && interview.status !== "cancelled") {
      throw new ActionError(
        "Only scheduled or cancelled interviews can be deleted. Archive completed interviews instead.",
      );
    }
    const hasEval = await InterviewEvaluation.exists({
      interviewId: interview._id,
    });
    if (hasEval) {
      throw new ActionError(
        "Interviews with evaluations cannot be deleted.",
      );
    }
    await interview.deleteOne();
    revalidatePath("/admin/interviews");
    revalidatePath("/interviewer");
    revalidatePath("/student/interviews");
    return op.respond({ success: true });
  } catch (error) {
    op.fail(error, { resourceId: interviewId });
    return toError(error);
  }
}

export async function resetInterviewEvaluationAdminAction(interviewId: string) {
  const op = createServerOp({
    domain: "GRADING",
    operation: "RESET_EVALUATION",
    source: "SERVER-ACTION",
    resourceId: interviewId,
  });

  try {
    const session = await requireAdmin();
    op.auth(session.user);
    if (!isValidObjectId(interviewId)) {
      throw new ActionError("Interview not found.");
    }
    await connectDB();
    const deleted = await InterviewEvaluation.findOneAndDelete({
      interviewId: new mongoose.Types.ObjectId(interviewId),
    });
    if (!deleted) {
      throw new ActionError("No evaluation exists for this interview.");
    }
    revalidatePath("/admin/interviews");
    revalidatePath("/interviewer/evaluations");
    revalidatePath(`/interviewer/evaluations/${interviewId}`);
    return op.respond({ success: true });
  } catch (error) {
    op.fail(error, { resourceId: interviewId });
    return toError(error);
  }
}

export async function getAiGradingConfiguredAction() {
  const { isAiGradingConfigured } = await import("@/lib/ai/subjective-grade");
  return { configured: isAiGradingConfigured() };
}
