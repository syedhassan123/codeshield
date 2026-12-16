import sharp from "sharp";
import { IDENTITY_COPY } from "@/lib/identity/constants";
import { decideEnrollment, decideVerification, type VerificationDecision } from "@/lib/identity/decision";
import { FaceIdentityModelError, analyzeIdentityImage } from "@/lib/identity/engine";
import { normalizeIdentityImage, type ImageRejectionCode } from "@/lib/identity/image";
import { isUnpaintedCameraSample } from "@/lib/identity/preview-frame";

export type EnrollmentFailureCode =
  | "INVALID_IMAGE"
  | "IMAGE_TOO_SMALL"
  | "CAMERA_NOT_READY"
  | "NO_FACE"
  | "MULTIPLE_FACES"
  | "FACE_TOO_SMALL"
  | "MODEL_UNAVAILABLE";

export type EnrollmentInspection =
  | { ok: true; jpeg: Buffer; descriptor: number[] }
  | { ok: false; message: string; code: EnrollmentFailureCode };

function imageFailureCode(code: ImageRejectionCode): EnrollmentFailureCode {
  if (code === "too-small") return "IMAGE_TOO_SMALL";
  return "INVALID_IMAGE";
}

async function readAnalysis(jpeg: Buffer) {
  try {
    return await analyzeIdentityImage(jpeg);
  } catch (error) {
    if (error instanceof FaceIdentityModelError) return null;
    throw error;
  }
}

async function maxColorChannel(jpeg: Buffer) {
  const stats = await sharp(jpeg).stats();
  return Math.max(0, ...stats.channels.slice(0, 3).map((channel) => channel.max));
}

export async function inspectEnrollmentImage(
  bytes: Buffer,
): Promise<EnrollmentInspection> {
  const image = await normalizeIdentityImage(bytes);
  if (!image.ok) {
    return { ok: false, message: image.message, code: imageFailureCode(image.code) };
  }
  if (isUnpaintedCameraSample(await maxColorChannel(image.jpeg))) {
    return {
      ok: false,
      message: IDENTITY_COPY.cameraFrame,
      code: "CAMERA_NOT_READY",
    };
  }
  const analysis = await readAnalysis(image.jpeg);
  if (!analysis) {
    return { ok: false, message: IDENTITY_COPY.unavailable, code: "MODEL_UNAVAILABLE" };
  }
  const decision = decideEnrollment(analysis);
  if (!decision.ok) {
    const code: EnrollmentFailureCode =
      decision.code === "no-face"
        ? "NO_FACE"
        : decision.code === "multiple-faces"
          ? "MULTIPLE_FACES"
          : "FACE_TOO_SMALL";
    return { ok: false, message: decision.message, code };
  }
  return { ok: true, jpeg: image.jpeg, descriptor: decision.descriptor };
}

export async function inspectVerificationImage(
  bytes: Buffer,
  enrolled: number[],
): Promise<
  | { ok: true; decision: VerificationDecision }
  | { ok: false; message: string; decision?: VerificationDecision }
> {
  const image = await normalizeIdentityImage(bytes);
  if (!image.ok) return { ok: false, message: image.message };
  if (isUnpaintedCameraSample(await maxColorChannel(image.jpeg))) {
    return { ok: false, message: IDENTITY_COPY.cameraFrame };
  }
  const analysis = await readAnalysis(image.jpeg);
  if (!analysis) return { ok: false, message: IDENTITY_COPY.unavailable };
  const decision = decideVerification(enrolled, analysis);
  if (!decision.ok) return { ok: false, message: decision.message, decision };
  return { ok: true, decision };
}
