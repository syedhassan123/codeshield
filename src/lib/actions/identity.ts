"use server";

import { z } from "zod";
import { ActionError, requireAdmin, requireStudent } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { createServerOp, maskId } from "@/lib/debug";
import { findPublishedAssessmentForStudent } from "@/lib/exam/access";
import { recordIdentityAudit } from "@/lib/identity/audit";
import {
  FACE_IDENTITY_VERSION,
  IDENTITY_COPY,
} from "@/lib/identity/constants";
import {
  isValidDescriptor,
  toPublicIdentityResult,
} from "@/lib/identity/decision";
import { decodeBase64IdentityImage } from "@/lib/identity/image";
import {
  inspectEnrollmentImage,
  inspectVerificationImage,
} from "@/lib/identity/inspect";
import { persistIdentityPhoto } from "@/lib/identity/persist";
import { isCurrentIdentityEnrollment } from "@/lib/identity/status";
import {
  issueIdentityVerification,
  voidPassedIdentityVerifications,
} from "@/lib/identity/verification-record";
import { getStorageProvider } from "@/lib/storage";
import { User } from "@/models/User";

const enrollSchema = z.object({
  imageBase64: z.string().min(32).max(8_000_000),
  consent: z.literal(true),
});

const verifySchema = z.object({
  assessmentId: z.string().min(1).max(64),
  imageBase64: z.string().min(32).max(8_000_000),
});

const resetSchema = z.object({
  id: z.string().min(1),
});

function failure(error: unknown, fallback: string) {
  if (error instanceof ActionError) return { error: error.message };
  if (error instanceof z.ZodError) {
    return { error: error.issues[0]?.message || fallback };
  }
  return { error: fallback };
}

export async function getStudentIdentityStatusAction() {
  const op = createServerOp({
    domain: "AUTH",
    operation: "IDENTITY_STATUS",
    source: "SERVER-ACTION",
  });
  try {
    const session = await requireStudent();
    op.auth(session.user);
    op.allowed("student identity status");
    await connectDB();
    const user = await User.findById(session.user.id).select(
      "role identityEnrollmentStatus faceIdentityVersion",
    );
    const enrolled = isCurrentIdentityEnrollment(user);
    op.success({ id: maskId(session.user.id), enrolled });
    return { enrolled };
  } catch (error) {
    op.fail("identity_status_failed");
    return failure(error, "Identity status could not be loaded.");
  }
}

export async function enrollStudentIdentityAction(raw: unknown) {
  const op = createServerOp({
    domain: "AUTH",
    operation: "IDENTITY_ENROLL",
    source: "SERVER-ACTION",
  });
  try {
    const session = await requireStudent();
    op.auth(session.user);
    op.allowed("student identity enroll");
    const parsed = enrollSchema.safeParse(raw);
    if (!parsed.success) {
      return { error: IDENTITY_COPY.consentRequired };
    }
    const decoded = decodeBase64IdentityImage(parsed.data.imageBase64);
    if (!decoded.ok) return { error: decoded.message };

    await connectDB();
    const user = await User.findOne({
      _id: session.user.id,
      role: "student",
    }).select(
      "+faceIdentityTemplate +profilePhotoStorageKey role identityEnrollmentStatus faceIdentityVersion",
    );
    if (!user) throw new ActionError("Account not found.");
    if (
      isCurrentIdentityEnrollment(user) &&
      isValidDescriptor(user.faceIdentityTemplate)
    ) {
      return { error: IDENTITY_COPY.alreadyEnrolled };
    }

    const inspected = await inspectEnrollmentImage(decoded.bytes);
    if (!inspected.ok) {
      op.fail("identity_enroll_rejected");
      return { error: inspected.message, code: inspected.code };
    }

    const previousKey = user.profilePhotoStorageKey || "";
    await persistIdentityPhoto({
      jpeg: inspected.jpeg,
      persist: async (storageKey) => {
        user.profilePhotoStorageKey = storageKey;
        user.faceIdentityTemplate = inspected.descriptor;
        user.faceIdentityVersion = FACE_IDENTITY_VERSION;
        user.identityEnrollmentStatus = "enrolled";
        user.markModified("faceIdentityTemplate");
        await user.save();
      },
    });

    if (previousKey && previousKey !== user.profilePhotoStorageKey) {
      const storage = await getStorageProvider();
      await storage.deleteObject(previousKey).catch(() => undefined);
    }

    await recordIdentityAudit({
      studentId: user._id.toString(),
      type: "IDENTITY_ENROLLMENT_COMPLETED",
      outcome: "enrolled",
    }).catch(() => undefined);

    op.success({ id: maskId(user._id.toString()) });
    return { ok: true as const, enrolled: true as const };
  } catch (error) {
    op.fail("identity_enroll_failed");
    return failure(error, IDENTITY_COPY.unavailable);
  }
}

export async function verifyStudentIdentityAction(raw: unknown) {
  const op = createServerOp({
    domain: "EXAM",
    operation: "IDENTITY_VERIFY",
    source: "SERVER-ACTION",
  });
  try {
    const session = await requireStudent();
    op.auth(session.user);
    op.allowed("student identity verify");
    const parsed = verifySchema.safeParse(raw);
    if (!parsed.success) {
      return { error: "Check the camera image and try again." };
    }
    const decoded = decodeBase64IdentityImage(parsed.data.imageBase64);
    if (!decoded.ok) return { error: decoded.message };

    await connectDB();
    const assessment = await findPublishedAssessmentForStudent(
      parsed.data.assessmentId,
      session.user.id,
    );
    const user = await User.findOne({
      _id: session.user.id,
      role: "student",
    }).select(
      "+faceIdentityTemplate role identityEnrollmentStatus faceIdentityVersion",
    );
    if (!user || !isCurrentIdentityEnrollment(user)) {
      return { error: IDENTITY_COPY.enrollFirst };
    }
    if (!isValidDescriptor(user.faceIdentityTemplate)) {
      return { error: IDENTITY_COPY.incomplete };
    }

    const inspected = await inspectVerificationImage(
      decoded.bytes,
      user.faceIdentityTemplate,
    );
    if (!inspected.ok) {
      await recordIdentityAudit({
        studentId: session.user.id,
        assessmentId: assessment._id.toString(),
        type: "IDENTITY_VERIFICATION_FAILED",
        outcome: inspected.decision?.code ?? "image-rejected",
      }).catch(() => undefined);
      op.success({
        id: maskId(session.user.id),
        outcome: inspected.decision?.code ?? "image-rejected",
      });
      return {
        error: inspected.message,
        contactAdmin: IDENTITY_COPY.contactAdmin,
      };
    }

    await issueIdentityVerification({
      studentId: session.user.id,
      assessmentId: assessment._id.toString(),
    });
    await recordIdentityAudit({
      studentId: session.user.id,
      assessmentId: assessment._id.toString(),
      type: "IDENTITY_VERIFICATION_PASSED",
      outcome: "match",
    }).catch(() => undefined);

    const pub = toPublicIdentityResult(inspected.decision);
    op.success({ id: maskId(session.user.id), outcome: "match" });
    return { ok: true as const, message: pub.message };
  } catch (error) {
    op.fail("identity_verify_failed");
    return failure(error, IDENTITY_COPY.unavailable);
  }
}

export async function resetStudentIdentityAction(raw: unknown) {
  const op = createServerOp({
    domain: "AUTH",
    operation: "IDENTITY_RESET",
    source: "SERVER-ACTION",
  });
  try {
    const session = await requireAdmin();
    op.auth(session.user);
    op.allowed("admin reset student identity enrollment");
    const parsed = resetSchema.parse(raw);
    await connectDB();
    const user = await User.findOne({
      _id: parsed.id,
      role: "student",
    }).select("+profilePhotoStorageKey");
    if (!user) throw new ActionError("Student not found.");

    const previousKey = user.profilePhotoStorageKey || "";
    await User.updateOne(
      { _id: user._id, role: "student" },
      {
        $set: {
          profilePhotoStorageKey: "",
          faceIdentityVersion: "",
          identityEnrollmentStatus: "none",
        },
        $unset: { faceIdentityTemplate: "" },
      },
    );
    await voidPassedIdentityVerifications(user._id.toString());
    if (previousKey) {
      const storage = await getStorageProvider();
      await storage.deleteObject(previousKey).catch(() => undefined);
    }
    await recordIdentityAudit({
      studentId: user._id.toString(),
      type: "IDENTITY_ENROLLMENT_RESET",
      outcome: "reset",
    }).catch(() => undefined);

    op.success({ id: maskId(user._id.toString()) });
    return { ok: true as const };
  } catch (error) {
    op.fail("identity_reset_failed");
    return failure(error, "Identity enrollment could not be reset.");
  }
}
