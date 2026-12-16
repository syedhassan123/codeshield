import mongoose from "mongoose";
import type { IdentityAuditType } from "@/lib/identity/audit-types";
import { IdentityAuditEvent } from "@/models/IdentityAuditEvent";

export type { IdentityAuditType } from "@/lib/identity/audit-types";
export { IDENTITY_AUDIT_TYPES } from "@/lib/identity/audit-types";

const OUTCOME_MAX = 64;

export async function recordIdentityAudit(input: {
  studentId: string;
  assessmentId?: string | null;
  type: IdentityAuditType;
  outcome?: string;
}) {
  if (!mongoose.Types.ObjectId.isValid(input.studentId)) return;
  const assessmentId =
    input.assessmentId && mongoose.Types.ObjectId.isValid(input.assessmentId)
      ? input.assessmentId
      : null;
  await IdentityAuditEvent.create({
    studentId: input.studentId,
    assessmentId,
    type: input.type,
    outcome: (input.outcome || "").slice(0, OUTCOME_MAX),
  });
}
