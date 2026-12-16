import mongoose from "mongoose";
import { ActionError } from "@/lib/auth-guards";
import {
  FACE_IDENTITY_VERSION,
  IDENTITY_COPY,
  IDENTITY_LIVENESS_STATUS,
  IDENTITY_VERIFICATION_TTL_MS,
} from "@/lib/identity/constants";
import { IdentityVerification } from "@/models/IdentityVerification";

export async function issueIdentityVerification(input: {
  studentId: string;
  assessmentId: string;
}) {
  const verifiedAt = new Date();
  const expiresAt = new Date(verifiedAt.getTime() + IDENTITY_VERIFICATION_TTL_MS);
  await IdentityVerification.create({
    studentId: input.studentId,
    assessmentId: input.assessmentId,
    status: "passed",
    verifiedAt,
    expiresAt,
    method: FACE_IDENTITY_VERSION,
    liveness: IDENTITY_LIVENESS_STATUS,
  });
  return { verifiedAt, expiresAt };
}

/**
 * Consume the latest unexpired pass for this student and assessment.
 * The browser does not supply the verification id.
 */
export async function consumeIdentityVerification(input: {
  studentId: string;
  assessmentId: string;
}) {
  if (
    !mongoose.Types.ObjectId.isValid(input.studentId) ||
    !mongoose.Types.ObjectId.isValid(input.assessmentId)
  ) {
    throw new ActionError(IDENTITY_COPY.required);
  }

  const now = new Date();
  const consumed = await IdentityVerification.findOneAndUpdate(
    {
      studentId: input.studentId,
      assessmentId: input.assessmentId,
      status: "passed",
      expiresAt: { $gt: now },
    },
    { $set: { status: "consumed", consumedAt: now } },
    { sort: { verifiedAt: -1 } },
  );

  if (consumed) return;

  const expired = await IdentityVerification.exists({
    studentId: input.studentId,
    assessmentId: input.assessmentId,
    status: "passed",
    expiresAt: { $lte: now },
  });
  throw new ActionError(expired ? IDENTITY_COPY.expired : IDENTITY_COPY.required);
}

export async function voidPassedIdentityVerifications(studentId: string) {
  if (!mongoose.Types.ObjectId.isValid(studentId)) return;
  await IdentityVerification.updateMany(
    { studentId, status: "passed" },
    { $set: { status: "void", voidedAt: new Date() } },
  );
}
