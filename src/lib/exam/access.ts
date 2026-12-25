import mongoose from "mongoose";
import { ActionError } from "@/lib/auth-guards";
import type { AssessmentDocument } from "@/models/Assessment";
import { Assessment } from "@/models/Assessment";

export const STUDENT_ASSESSMENT_ACCESS_MESSAGES = {
  unavailable: "Assessment unavailable",
  not_started: "Assessment has not started yet",
  not_assigned: "You are not assigned to this assessment",
  no_longer_available: "Assessment is no longer available",
} as const;

export type StudentAssessmentAccessReason =
  keyof typeof STUDENT_ASSESSMENT_ACCESS_MESSAGES;

export type StudentAssessmentAccess =
  | { ok: true; doc: AssessmentDocument }
  | {
      ok: false;
      reason: StudentAssessmentAccessReason;
      doc: AssessmentDocument | null;
    };

function isAssignedToStudent(
  doc: AssessmentDocument,
  studentOid: mongoose.Types.ObjectId,
) {
  if ((doc.visibility ?? "all") !== "assigned") return true;
  return (doc.assignedStudentIds ?? []).some(
    (id) => id.toString() === studentOid.toString(),
  );
}

function identityFilter(idOrCode: string) {
  return mongoose.Types.ObjectId.isValid(idOrCode)
    ? { $or: [{ _id: idOrCode }, { code: idOrCode }] }
    : { code: idOrCode };
}

export async function resolveStudentAssessmentAccess(
  idOrCode: string,
  studentId: string,
): Promise<StudentAssessmentAccess> {
  const studentOid = new mongoose.Types.ObjectId(studentId);
  const doc = await Assessment.findOne(identityFilter(idOrCode));

  if (!doc) {
    return { ok: false, reason: "unavailable", doc: null };
  }

  if (!isAssignedToStudent(doc, studentOid)) {
    return { ok: false, reason: "not_assigned", doc };
  }

  if (doc.status === "draft") {
    return { ok: false, reason: "unavailable", doc };
  }

  if (doc.status === "completed") {
    return { ok: false, reason: "no_longer_available", doc };
  }

  if (doc.status === "scheduled") {
    if (doc.scheduledAt && new Date(doc.scheduledAt).getTime() > Date.now()) {
      return { ok: false, reason: "not_started", doc };
    }
    return { ok: false, reason: "no_longer_available", doc };
  }

  if (doc.status !== "published") {
    return { ok: false, reason: "unavailable", doc };
  }

  if (doc.scheduledAt && new Date(doc.scheduledAt).getTime() > Date.now()) {
    return { ok: false, reason: "not_started", doc };
  }

  return { ok: true, doc };
}

export async function findPublishedAssessmentForStudent(
  idOrCode: string,
  studentId: string,
): Promise<AssessmentDocument> {
  const access = await resolveStudentAssessmentAccess(idOrCode, studentId);
  if (!access.ok) {
    throw new ActionError(STUDENT_ASSESSMENT_ACCESS_MESSAGES[access.reason]);
  }
  return access.doc;
}
