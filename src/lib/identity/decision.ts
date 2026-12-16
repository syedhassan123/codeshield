import {
  FACE_DESCRIPTOR_LENGTH,
  IDENTITY_COPY,
  MIN_FACE_BOX_PX,
  MIN_FACE_DETECTION_SCORE,
  faceMatchMaxDistance,
} from "@/lib/identity/constants";

export const IDENTITY_DECISION_CODES = [
  "match",
  "no-match",
  "insufficient-quality",
  "no-face",
  "multiple-faces",
  "liveness-failed",
] as const;

export type IdentityDecisionCode = (typeof IDENTITY_DECISION_CODES)[number];

export type FaceAnalysis = {
  faceCount: number;
  score: number;
  boxWidth: number;
  boxHeight: number;
  imageWidth: number;
  imageHeight: number;
  descriptor: number[] | null;
};

export type EnrollmentDecision =
  | { ok: true; descriptor: number[] }
  | {
      ok: false;
      code: "no-face" | "multiple-faces" | "insufficient-quality";
      message: string;
    };

export type VerificationDecision =
  | { ok: true; code: "match" }
  | {
      ok: false;
      code: Exclude<IdentityDecisionCode, "match">;
      message: string;
    };

export type PublicIdentityResult =
  | { ok: true; code: "match"; message: string }
  | { ok: false; code: Exclude<IdentityDecisionCode, "match">; message: string };

export function isValidDescriptor(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === FACE_DESCRIPTOR_LENGTH &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

export function euclideanDistance(left: number[], right: number[]) {
  if (left.length !== right.length || left.length === 0) {
    return Number.POSITIVE_INFINITY;
  }
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) {
    const delta = left[index] - right[index];
    sum += delta * delta;
  }
  return Math.sqrt(sum);
}

function faceIsUsable(analysis: FaceAnalysis) {
  return (
    analysis.faceCount === 1 &&
    isValidDescriptor(analysis.descriptor) &&
    analysis.score >= MIN_FACE_DETECTION_SCORE &&
    Math.min(analysis.boxWidth, analysis.boxHeight) >= MIN_FACE_BOX_PX
  );
}

type PresenceFailure = {
  ok: false;
  code: "no-face" | "multiple-faces" | "insufficient-quality";
  message: string;
};

function presenceProblem(
  analysis: FaceAnalysis,
  messages: {
    noFace: string;
    multiple: string;
    quality: string;
  },
): PresenceFailure | null {
  if (analysis.faceCount <= 0) {
    return { ok: false, code: "no-face", message: messages.noFace };
  }
  if (analysis.faceCount > 1) {
    return { ok: false, code: "multiple-faces", message: messages.multiple };
  }
  if (!faceIsUsable(analysis)) {
    return {
      ok: false,
      code: "insufficient-quality",
      message: messages.quality,
    };
  }
  return null;
}

export function decideEnrollment(analysis: FaceAnalysis): EnrollmentDecision {
  const problem = presenceProblem(analysis, {
    noFace: IDENTITY_COPY.noFace,
    multiple: IDENTITY_COPY.multiple,
    quality: IDENTITY_COPY.quality,
  });
  if (problem) return problem;
  return { ok: true, descriptor: analysis.descriptor! };
}

/**
 * 1:1 comparison against the enrolled template only.
 * Does not search other students. Does not claim liveness.
 */
export function decideVerification(
  enrolled: number[],
  analysis: FaceAnalysis,
): VerificationDecision {
  const problem = presenceProblem(analysis, {
    noFace: IDENTITY_COPY.liveNoFace,
    multiple: IDENTITY_COPY.liveMultiple,
    quality: IDENTITY_COPY.liveQuality,
  });
  if (problem) return problem;
  if (!isValidDescriptor(enrolled)) {
    return {
      ok: false,
      code: "insufficient-quality",
      message: IDENTITY_COPY.incomplete,
    };
  }
  const distance = euclideanDistance(enrolled, analysis.descriptor!);
  if (distance < faceMatchMaxDistance()) {
    return { ok: true, code: "match" };
  }
  return { ok: false, code: "no-match", message: IDENTITY_COPY.noMatch };
}

export function toPublicIdentityResult(
  decision: VerificationDecision,
): PublicIdentityResult {
  if (decision.ok) {
    return { ok: true, code: "match", message: IDENTITY_COPY.verified };
  }
  return { ok: false, code: decision.code, message: decision.message };
}
