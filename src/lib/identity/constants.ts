/**
 * Pre-exam 1:1 face identity settings.
 * These values are not proctoring thresholds and must not be reused for
 * head pose, eye gaze, or risk scoring.
 */

/** face-api faceRecognitionNet descriptor length. */
export const FACE_DESCRIPTOR_LENGTH = 128;

/**
 * Euclidean distance on 128-d faceRecognitionNet descriptors.
 * A face matches only when the distance is strictly below this value.
 * 0.6 is the upstream face-api FaceMatcher default. It has not been
 * calibrated on CodeShield cameras. This number is not a probability
 * and must not be shown as a confidence percentage.
 * Override with FACE_MATCH_MAX_EUCLIDEAN_DISTANCE for evaluation only.
 */
export const DEFAULT_FACE_MATCH_MAX_EUCLIDEAN_DISTANCE = 0.6;

export const FACE_IDENTITY_VERSION = "face-api-ssd-resnet128-euclidean-v1";

/**
 * A passed pre-exam check authorizes one new attempt for one assessment.
 * It expires after 5 minutes and is consumed when that attempt is created.
 */
export const IDENTITY_VERIFICATION_TTL_MS = 5 * 60 * 1000;

export const MAX_IDENTITY_IMAGE_BYTES = 5 * 1024 * 1024;
export const MIN_IMAGE_EDGE_PX = 240;
export const MAX_ANALYSIS_EDGE_PX = 800;
export const MIN_FACE_BOX_PX = 80;
export const MIN_FACE_DETECTION_SCORE = 0.5;
export const FACE_DETECTOR_MIN_CONFIDENCE = 0.35;

/**
 * Anti-spoof liveness is not implemented.
 * A live camera frame is only a presence capture.
 */
export const IDENTITY_LIVENESS_STATUS = "not-implemented" as const;

export const IDENTITY_COPY = {
  notice:
    "This photo is used only to verify that you are the student starting an assessment. It is stored privately and is not used to infer age, gender, or any other personal attribute.",
  consentRequired:
    "Please confirm that your photo may be used for pre-exam identity verification.",
  missingPhoto: "A profile photo is required for student registration.",
  unsupported: "Please upload a JPEG, PNG, or WebP photo.",
  oversized: "That photo is too large. Please upload an image under 5 MB.",
  corrupt:
    "The image could not be read. Please upload a clear photo containing only your face.",
  tooSmall:
    "The photo is too small. Please upload a clearer, closer photo of your face.",
  noFace: "Please upload a clear photo containing only your face.",
  multiple:
    "Multiple faces were detected. Please use a photo containing only you.",
  quality:
    "We couldn't get a clear view of your face. Please upload a clearer, closer photo containing only you.",
  cameraStarting: "Camera is still starting. Please wait.",
  cameraFrame: "Camera image is not ready. Please wait and try again.",
  liveNoFace: "No face was detected. Face the camera directly and try again.",
  liveMultiple:
    "Multiple faces were detected. Please make sure only you are in view, then try again.",
  liveQuality:
    "We couldn't get a clear view of your face. Improve the lighting, face the camera directly, and try again.",
  noMatch:
    "We couldn't confirm this is the same person as the registered profile photo. Try again with better lighting. This does not suspend your account.",
  verified: "Identity verified.",
  unavailable:
    "Identity verification is temporarily unavailable. Please try again later. Your account has not been suspended.",
  expired:
    "Identity verification expired. Verify your face again, then start the assessment.",
  required:
    "Identity verification is required before this assessment can start.",
  alreadyEnrolled:
    "A profile photo is already enrolled for this account. Contact an administrator if it needs to be replaced.",
  incomplete:
    "Identity enrollment is incomplete. Contact an administrator before starting an assessment.",
  enrollFirst:
    "Add a clear profile photo of yourself before identity verification. This does not change your account status.",
  contactAdmin:
    "If verification keeps failing, contact an administrator. A failed check does not suspend your account or submit an exam.",
  notStudent: "Profile photos are required for student accounts only.",
} as const;

export function faceMatchMaxDistance() {
  const raw = process.env.FACE_MATCH_MAX_EUCLIDEAN_DISTANCE;
  if (!raw) return DEFAULT_FACE_MATCH_MAX_EUCLIDEAN_DISTANCE;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value >= 1.5) {
    return DEFAULT_FACE_MATCH_MAX_EUCLIDEAN_DISTANCE;
  }
  return value;
}

export function isIdentityStartError(message: string) {
  return message.startsWith("Identity verification");
}
