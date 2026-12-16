/**
 * Pre-exam identity gate checks.
 * Run: npx tsx --env-file=.env.local scripts/verify-identity-gate.ts
 *
 * Does not change proctoring thresholds. Face samples are downloaded at runtime
 * and are not stored on student accounts.
 */
import fs from "fs";
import path from "path";
import sharp from "sharp";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db";
import {
  DEFAULT_FACE_MATCH_MAX_EUCLIDEAN_DISTANCE,
  FACE_DESCRIPTOR_LENGTH,
  FACE_IDENTITY_VERSION,
  IDENTITY_COPY,
  IDENTITY_LIVENESS_STATUS,
  IDENTITY_VERIFICATION_TTL_MS,
  MAX_IDENTITY_IMAGE_BYTES,
} from "../src/lib/identity/constants";
import {
  decideEnrollment,
  decideVerification,
  euclideanDistance,
  toPublicIdentityResult,
  type FaceAnalysis,
} from "../src/lib/identity/decision";
import { analyzeIdentityImage } from "../src/lib/identity/engine";
import {
  inspectEnrollmentImage,
  inspectVerificationImage,
} from "../src/lib/identity/inspect";
import {
  isUnpaintedCameraSample,
  maxChannelInRgba,
} from "../src/lib/identity/preview-frame";
import {
  normalizeIdentityImage,
  sniffIdentityImageType,
} from "../src/lib/identity/image";
import { persistIdentityPhoto, persistWithRollback } from "../src/lib/identity/persist";
import { isCurrentIdentityEnrollment } from "../src/lib/identity/status";
import { recordIdentityAudit } from "../src/lib/identity/audit";
import {
  consumeIdentityVerification,
  issueIdentityVerification,
  voidPassedIdentityVerifications,
} from "../src/lib/identity/verification-record";
import { buildIdentityPhotoObjectKey, getStorageProvider } from "../src/lib/storage";
import { Attempt } from "../src/models/Attempt";
import { IdentityAuditEvent } from "../src/models/IdentityAuditEvent";
import { IdentityVerification } from "../src/models/IdentityVerification";
import { SecurityEvent } from "../src/models/SecurityEvent";
import { User } from "../src/models/User";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

function read(rel: string) {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf8");
}

function usable(descriptor: number[]): FaceAnalysis {
  return {
    faceCount: 1,
    score: 0.95,
    boxWidth: 180,
    boxHeight: 200,
    imageWidth: 480,
    imageHeight: 480,
    descriptor,
  };
}

async function download(url: string) {
  const response = await fetch(url, {
    headers: { "user-agent": "CodeShieldIdentityTest/1.0" },
  });
  if (!response.ok) throw new Error(`download failed ${response.status} ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  assert(
    IDENTITY_VERIFICATION_TTL_MS === 5 * 60 * 1000,
    "verification TTL is 5 minutes",
  );
  assert(
    IDENTITY_LIVENESS_STATUS === "not-implemented",
    "liveness is explicitly not implemented",
  );
  assert(
    DEFAULT_FACE_MATCH_MAX_EUCLIDEAN_DISTANCE === 0.6,
    "default euclidean threshold is the face-api FaceMatcher default 0.6",
  );

  const zeros = Array.from({ length: FACE_DESCRIPTOR_LENGTH }, () => 0);
  const same = decideVerification(zeros, usable(zeros));
  assert(same.ok && same.code === "match", "identical descriptor is a match");

  const edge = zeros.slice();
  edge[0] = 0.6;
  const borderline = decideVerification(zeros, usable(edge));
  assert(
    !borderline.ok && borderline.code === "no-match",
    "distance equal to 0.6 is not a match",
  );

  const far = Array.from({ length: FACE_DESCRIPTOR_LENGTH }, () => 1);
  const different = decideVerification(zeros, usable(far));
  assert(
    !different.ok && different.code === "no-match",
    "distant descriptor is no-match",
  );
  assert(
    !different.ok && different.code !== "liveness-failed",
    "a descriptor mismatch is not reported as liveness",
  );

  const noFace = decideEnrollment({ ...usable(zeros), faceCount: 0, descriptor: null });
  assert(
    !noFace.ok && noFace.code === "no-face" && noFace.message === IDENTITY_COPY.noFace,
    "zero faces use the clear-photo message",
  );
  const multiple = decideEnrollment({
    ...usable(zeros),
    faceCount: 2,
    descriptor: null,
  });
  assert(
    !multiple.ok &&
      multiple.code === "multiple-faces" &&
      multiple.message === IDENTITY_COPY.multiple,
    "multiple faces are rejected with the only-you message",
  );
  const tiny = decideVerification(zeros, {
    ...usable(zeros),
    boxWidth: 30,
    boxHeight: 40,
  });
  assert(
    !tiny.ok && tiny.code === "insufficient-quality",
    "a tiny face is insufficient quality, not a mismatch",
  );
  const weak = decideVerification(zeros, { ...usable(zeros), score: 0.2 });
  assert(
    !weak.ok && weak.code === "insufficient-quality",
    "a low detection score is insufficient quality",
  );

  const pub = toPublicIdentityResult(same);
  assert(
    Object.keys(pub).sort().join(",") === "code,message,ok",
    "public verification result has no embedding or distance",
  );

  assert(!isCurrentIdentityEnrollment(null), "missing user is not enrolled");
  assert(
    !isCurrentIdentityEnrollment({
      role: "student",
      identityEnrollmentStatus: "none",
      faceIdentityVersion: "",
    }),
    "student without enrollment is not enrolled",
  );
  assert(
    !isCurrentIdentityEnrollment({
      role: "admin",
      identityEnrollmentStatus: "enrolled",
      faceIdentityVersion: FACE_IDENTITY_VERSION,
    }),
    "admin enrollment flag does not count as a student identity",
  );
  assert(
    isCurrentIdentityEnrollment({
      role: "student",
      identityEnrollmentStatus: "enrolled",
      faceIdentityVersion: FACE_IDENTITY_VERSION,
    }),
    "current student enrollment is recognized",
  );

  const gray = await sharp({
    create: {
      width: 320,
      height: 320,
      channels: 3,
      background: { r: 180, g: 180, b: 180 },
    },
  })
    .jpeg()
    .toBuffer();
  const png = await sharp(gray).png().toBuffer();
  const webp = await sharp(gray).webp().toBuffer();
  assert(sniffIdentityImageType(gray) === "jpeg", "jpeg magic detected");
  assert(sniffIdentityImageType(png) === "png", "png magic detected");
  assert(sniffIdentityImageType(webp) === "webp", "webp magic detected");
  assert(
    isUnpaintedCameraSample(maxChannelInRgba(new Uint8ClampedArray([0, 0, 0, 255]))),
    "a black pixel is an unpainted camera frame",
  );
  assert(
    !isUnpaintedCameraSample(
      maxChannelInRgba(new Uint8ClampedArray([30, 20, 10, 255])),
    ),
    "a visible pixel is not an unpainted camera frame",
  );
  const black = await sharp({
    create: {
      width: 240,
      height: 240,
      channels: 3,
      background: { r: 0, g: 0, b: 0 },
    },
  })
    .jpeg()
    .toBuffer();
  const unpainted = await inspectVerificationImage(
    black,
    Array.from({ length: FACE_DESCRIPTOR_LENGTH }, () => 0),
  );
  assert(
    !unpainted.ok &&
      unpainted.message === IDENTITY_COPY.cameraFrame &&
      !unpainted.decision,
    "an unpainted camera frame is not reported as no-face",
  );
  const unpaintedEnrollment = await inspectEnrollmentImage(black);
  assert(
    !unpaintedEnrollment.ok &&
      unpaintedEnrollment.code === "CAMERA_NOT_READY" &&
      unpaintedEnrollment.message === IDENTITY_COPY.cameraFrame,
    "an unpainted enrollment photo is a camera error, not no-face",
  );
  const sideways = await sharp({
    create: {
      width: 400,
      height: 240,
      channels: 3,
      background: { r: 180, g: 140, b: 90 },
    },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const oriented = await normalizeIdentityImage(sideways);
  assert(
    oriented.ok && oriented.width === 240 && oriented.height === 400,
    "EXIF orientation is applied before face detection",
  );
  assert((await normalizeIdentityImage(png)).ok, "png decodes");
  assert((await normalizeIdentityImage(webp)).ok, "webp decodes");

  const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(32)]);
  const gifResult = await normalizeIdentityImage(gif);
  assert(
    !gifResult.ok && gifResult.message === IDENTITY_COPY.unsupported,
    "unsupported file is rejected",
  );

  const oversized = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff]),
    Buffer.alloc(MAX_IDENTITY_IMAGE_BYTES),
  ]);
  const oversizedResult = await normalizeIdentityImage(oversized);
  assert(
    !oversizedResult.ok && oversizedResult.message === IDENTITY_COPY.oversized,
    "oversized image is rejected",
  );

  const corrupt = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33]);
  const corruptResult = await normalizeIdentityImage(corrupt);
  assert(
    !corruptResult.ok && corruptResult.message === IDENTITY_COPY.corrupt,
    "corrupt image is rejected",
  );

  const small = await sharp({
    create: {
      width: 40,
      height: 40,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .jpeg()
    .toBuffer();
  const smallResult = await normalizeIdentityImage(small);
  assert(
    !smallResult.ok && smallResult.message === IDENTITY_COPY.tooSmall,
    "tiny image is rejected before face detection",
  );

  let rolledBack = false;
  let persistFailed = false;
  try {
    await persistWithRollback({
      put: async () => undefined,
      persist: async () => {
        throw new Error("registration failed");
      },
      rollback: async () => {
        rolledBack = true;
      },
    });
  } catch {
    persistFailed = true;
  }
  assert(persistFailed && rolledBack, "registration failure after upload rolls back storage");

  const storage = await getStorageProvider();
  let orphanKey = "";
  let orphanThrew = false;
  try {
    await persistIdentityPhoto({
      jpeg: gray,
      persist: async (storageKey) => {
        orphanKey = storageKey;
        throw new Error("registration failed");
      },
    });
  } catch {
    orphanThrew = true;
  }
  const orphan = orphanKey ? await storage.headObject?.(orphanKey) : { contentLength: 1 };
  assert(
    orphanThrew && orphanKey.startsWith("identity/photos/") && !orphan,
    "stored photo is deleted when registration persist fails",
  );

  const photoKey = buildIdentityPhotoObjectKey();
  assert(
    photoKey.startsWith("identity/photos/") && !photoKey.includes("public"),
    "identity photos use a private storage key",
  );

  const examSrc = read("src/lib/actions/exam.ts");
  const startFn = examSrc.slice(
    examSrc.indexOf("export async function startExamAction"),
    examSrc.indexOf("export async function loadExamSessionAction"),
  );
  const resumeAt = startFn.indexOf('mode: "resume"');
  const consumeAt = startFn.indexOf("consumeIdentityVerification");
  const createAt = startFn.indexOf("Attempt.create");
  assert(
    resumeAt > 0 && resumeAt < consumeAt && consumeAt < createAt,
    "resume returns before verification, and verification is consumed before attempt create",
  );

  const identitySrc = read("src/lib/actions/identity.ts");
  assert(identitySrc.includes("requireStudent()"), "verification requires a student session");
  assert(identitySrc.includes("requireAdmin()"), "identity reset requires an admin");
  assert(!identitySrc.includes("SecurityEvent"), "identity flow does not write SecurityEvents");
  assert(!identitySrc.includes("suspended"), "identity flow does not suspend students");
  assert(!identitySrc.includes("parsed.data.studentId"), "client cannot choose the student id");
  assert(identitySrc.includes("session.user.id"), "verification is bound to the session student");

  const engineSrc = read("src/lib/identity/engine.ts");
  assert(!engineSrc.includes("withAgeAndGender"), "age is not inferred");
  assert(!engineSrc.includes("withFaceExpressions"), "emotion is not inferred");
  assert(!engineSrc.includes("ageGenderNet"), "age/gender model is not loaded");
  assert(!engineSrc.includes("faceExpressionNet"), "expression model is not loaded");

  const authSrc = read("src/lib/actions/auth.ts");
  assert(authSrc.includes("emailVerified: false"), "registration still requires email verification");
  assert(authSrc.includes("issueEmailOtp"), "registration OTP is still issued");
  assert(authSrc.includes("identityConsent"), "registration requires identity notice consent");

  const faceDir = path.join(process.cwd(), "src", "lib", "face");
  for (const file of fs.readdirSync(faceDir)) {
    if (file === "detector.ts" || file.startsWith("head-pose") || file.startsWith("eye-gaze")) {
      const body = fs.readFileSync(path.join(faceDir, file), "utf8");
      assert(
        !body.includes("faceIdentityTemplate"),
        `${file} does not reference identity templates`,
      );
    }
  }

  console.log("Loading face identity models and sample portraits…");
  const [obamaBytes, obamaAgainBytes, bidenBytes] = await Promise.all([
    download(
      "https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/obama.jpg",
    ),
    download(
      "https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/obama2.jpg",
    ),
    download(
      "https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/biden.jpg",
    ),
  ]);

  const obama = await inspectEnrollmentImage(obamaBytes);
  assert(obama.ok, "clear single-face portrait enrolls");
  if (!obama.ok) return;
  assert(
    obama.descriptor.length === FACE_DESCRIPTOR_LENGTH,
    "enrollment descriptor is 128-d",
  );

  const obamaAgain = await analyzeIdentityImage(obama.jpeg);
  const sameDistance = euclideanDistance(
    obama.descriptor,
    obamaAgain.descriptor ?? [],
  );
  console.log(`same-image euclidean distance: ${sameDistance.toFixed(4)}`);
  const sameDecision = decideVerification(obama.descriptor, obamaAgain);
  assert(sameDecision.ok && sameDecision.code === "match", "same portrait matches itself");

  const samePersonNorm = await normalizeIdentityImage(obamaAgainBytes);
  assert(samePersonNorm.ok, "second photo of the same person decodes");
  if (!samePersonNorm.ok) return;
  const samePerson = await analyzeIdentityImage(samePersonNorm.jpeg);
  const samePersonDistance = euclideanDistance(
    obama.descriptor,
    samePerson.descriptor ?? [],
  );
  console.log(
    `same-person different-photo euclidean distance: ${samePersonDistance.toFixed(4)}`,
  );
  const samePersonDecision = decideVerification(obama.descriptor, samePerson);
  assert(
    samePersonDecision.ok && samePersonDecision.code === "match",
    "a second photo of the same person matches",
  );

  const einsteinNorm = await normalizeIdentityImage(bidenBytes);
  assert(einsteinNorm.ok, "second portrait decodes");
  if (!einsteinNorm.ok) return;
  const einstein = await analyzeIdentityImage(einsteinNorm.jpeg);
  const differentDistance = euclideanDistance(
    obama.descriptor,
    einstein.descriptor ?? [],
  );
  console.log(
    `different-person euclidean distance: ${differentDistance.toFixed(4)} (threshold < ${DEFAULT_FACE_MATCH_MAX_EUCLIDEAN_DISTANCE})`,
  );
  const differentDecision = decideVerification(obama.descriptor, einstein);
  assert(
    !differentDecision.ok && differentDecision.code === "no-match",
    "a different person does not match",
  );

  const blank = await analyzeIdentityImage(gray);
  const blankDecision = decideEnrollment(blank);
  assert(
    !blankDecision.ok && blankDecision.code === "no-face",
    "a blank image has no face",
  );

  const leftFace = await sharp(obama.jpeg).resize({ height: 600 }).jpeg().toBuffer();
  const rightFace = await sharp(samePersonNorm.jpeg)
    .resize({ height: 600 })
    .jpeg()
    .toBuffer();
  const leftMeta = await sharp(leftFace).metadata();
  const rightMeta = await sharp(rightFace).metadata();
  const leftWidth = leftMeta.width ?? 0;
  const side = await sharp({
    create: {
      width: leftWidth + (rightMeta.width ?? 0),
      height: 600,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .composite([
      { input: leftFace, left: 0, top: 0 },
      { input: rightFace, left: leftWidth, top: 0 },
    ])
    .jpeg()
    .toBuffer();
  const crowded = await analyzeIdentityImage(side);
  console.log(`composite face count: ${crowded.faceCount}`);
  const crowdedDecision = decideEnrollment(crowded);
  assert(
    !crowdedDecision.ok && crowdedDecision.code === "multiple-faces",
    "a photo with two people is rejected",
  );

  const tinyFace = await sharp({
    create: {
      width: 400,
      height: 400,
      channels: 3,
      background: { r: 200, g: 200, b: 200 },
    },
  })
    .composite([
      {
        input: await sharp(obama.jpeg).resize(48, 48).jpeg().toBuffer(),
        left: 176,
        top: 176,
      },
    ])
    .jpeg()
    .toBuffer();
  const tinyAnalysis = await analyzeIdentityImage(tinyFace);
  const tinyDecision = decideEnrollment(tinyAnalysis);
  assert(
    !tinyDecision.ok &&
      (tinyDecision.code === "no-face" ||
        tinyDecision.code === "insufficient-quality"),
    "an unusably small face is not enrolled",
  );
  if (tinyDecision.ok) {
    throw new Error("FAIL: an unusably small face was enrolled");
  }
  if (differentDecision.ok) {
    throw new Error("FAIL: a different person matched");
  }
  const tinyCode: string = tinyDecision.code;
  const differentCode: string = differentDecision.code;
  assert(
    tinyCode !== "liveness-failed" && differentCode !== "liveness-failed",
    "static comparison does not claim liveness failure or success",
  );

  await connectDB();
  const studentCount = await User.countDocuments({ role: "student" });
  const enrolledCount = await User.countDocuments({
    role: "student",
    identityEnrollmentStatus: "enrolled",
    faceIdentityVersion: FACE_IDENTITY_VERSION,
  });
  console.log(
    `Existing students: ${studentCount}. Current identity enrollment: ${enrolledCount}. Need enrollment before a new attempt: ${studentCount - enrolledCount}.`,
  );

  const stamp = Date.now();
  const createdIds: mongoose.Types.ObjectId[] = [];
  try {
    const legacyEmail = `legacy-${stamp}@identity-gate.test`;
    await User.collection.insertOne({
      email: legacyEmail,
      passwordHash: "not-a-login",
      name: "Legacy Student",
      role: "student",
      status: "active",
      emailVerified: true,
      avatar: "LS",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const legacy = await User.findOne({ email: legacyEmail });
    assert(legacy, "legacy student inserted");
    createdIds.push(legacy!._id);
    assert(
      !isCurrentIdentityEnrollment(legacy),
      "existing student without a photo is not treated as enrolled",
    );

    const studentA = await User.create({
      email: `student-a-${stamp}@identity-gate.test`,
      passwordHash: "not-a-login",
      name: "Student A",
      role: "student",
      status: "active",
      emailVerified: true,
      avatar: "SA",
      identityEnrollmentStatus: "enrolled",
      faceIdentityVersion: FACE_IDENTITY_VERSION,
      profilePhotoStorageKey: "identity/photos/not-a-real-file.jpg",
      faceIdentityTemplate: obama.descriptor,
    });
    const studentB = await User.create({
      email: `student-b-${stamp}@identity-gate.test`,
      passwordHash: "not-a-login",
      name: "Student B",
      role: "student",
      status: "active",
      emailVerified: true,
      avatar: "SB",
      identityEnrollmentStatus: "enrolled",
      faceIdentityVersion: FACE_IDENTITY_VERSION,
      faceIdentityTemplate: einstein.descriptor ?? zeros,
    });
    createdIds.push(studentA._id, studentB._id);

    const hidden = await User.findById(studentA._id).lean();
    assert(
      hidden &&
        !("faceIdentityTemplate" in hidden) &&
        !("profilePhotoStorageKey" in hidden),
      "template and photo key are hidden from default queries",
    );
    const revealed = await User.findById(studentA._id)
      .select("+faceIdentityTemplate +profilePhotoStorageKey")
      .lean();
    assert(
      Array.isArray(revealed?.faceIdentityTemplate) &&
        revealed.faceIdentityTemplate.length === FACE_DESCRIPTOR_LENGTH,
      "template is readable only with an explicit select",
    );

    const assessmentA = new mongoose.Types.ObjectId();
    const assessmentB = new mongoose.Types.ObjectId();
    const attemptsBefore = await Attempt.countDocuments({ studentId: studentA._id });
    const securityBefore = await SecurityEvent.countDocuments({
      userId: studentA._id,
    });

    await recordIdentityAudit({
      studentId: studentA._id.toString(),
      assessmentId: assessmentA.toString(),
      type: "IDENTITY_VERIFICATION_FAILED",
      outcome: "no-match",
    });
    const afterFailure = await User.findById(studentA._id);
    assert(afterFailure?.status === "active", "failed verification does not suspend the student");
    const securityAfter = await SecurityEvent.countDocuments({
      userId: studentA._id,
    });
    assert(
      securityAfter === securityBefore,
      "failed pre-exam verification does not write a SecurityEvent",
    );
    const audit = await IdentityAuditEvent.findOne({
      studentId: studentA._id,
      type: "IDENTITY_VERIFICATION_FAILED",
    }).lean();
    assert(audit?.outcome === "no-match", "audit stores only the decision code");
    assert(
      !("descriptor" in (audit ?? {})) && !JSON.stringify(audit).includes("faceIdentity"),
      "audit document does not contain a face template",
    );

    await issueIdentityVerification({
      studentId: studentA._id.toString(),
      assessmentId: assessmentA.toString(),
    });
    const issued = await IdentityVerification.findOne({
      studentId: studentA._id,
      assessmentId: assessmentA,
      status: "passed",
    });
    assert(issued?.liveness === "not-implemented", "verification record does not claim liveness");
    assert(issued?.method === FACE_IDENTITY_VERSION, "verification method is recorded");

    let foreignBlocked = false;
    try {
      await consumeIdentityVerification({
        studentId: studentB._id.toString(),
        assessmentId: assessmentA.toString(),
      });
    } catch {
      foreignBlocked = true;
    }
    assert(foreignBlocked, "student B cannot consume student A's verification");
    const stillPassed = await IdentityVerification.findOne({
      studentId: studentA._id,
      assessmentId: assessmentA,
      status: "passed",
    });
    assert(stillPassed, "foreign consume leaves the original verification unused");

    let otherAssessmentBlocked = false;
    try {
      await consumeIdentityVerification({
        studentId: studentA._id.toString(),
        assessmentId: assessmentB.toString(),
      });
    } catch {
      otherAssessmentBlocked = true;
    }
    assert(
      otherAssessmentBlocked,
      "verification for assessment A cannot start assessment B",
    );

    await consumeIdentityVerification({
      studentId: studentA._id.toString(),
      assessmentId: assessmentA.toString(),
    });
    let reused = false;
    try {
      await consumeIdentityVerification({
        studentId: studentA._id.toString(),
        assessmentId: assessmentA.toString(),
      });
    } catch {
      reused = true;
    }
    assert(reused, "a consumed verification cannot be reused");

    await IdentityVerification.create({
      studentId: studentA._id,
      assessmentId: assessmentB,
      status: "passed",
      verifiedAt: new Date(Date.now() - 60 * 60 * 1000),
      expiresAt: new Date(Date.now() - 1000),
      method: FACE_IDENTITY_VERSION,
      liveness: IDENTITY_LIVENESS_STATUS,
    });
    let expired = false;
    let expiredMessage = "";
    try {
      await consumeIdentityVerification({
        studentId: studentA._id.toString(),
        assessmentId: assessmentB.toString(),
      });
    } catch (error) {
      expired = true;
      expiredMessage = error instanceof Error ? error.message : "";
    }
    assert(
      expired && expiredMessage === IDENTITY_COPY.expired,
      "expired verification cannot start an assessment",
    );

    await issueIdentityVerification({
      studentId: studentA._id.toString(),
      assessmentId: assessmentA.toString(),
    });
    await voidPassedIdentityVerifications(studentA._id.toString());
    let voided = false;
    try {
      await consumeIdentityVerification({
        studentId: studentA._id.toString(),
        assessmentId: assessmentA.toString(),
      });
    } catch {
      voided = true;
    }
    assert(voided, "a reset voids an unused verification");

    const attemptsAfter = await Attempt.countDocuments({ studentId: studentA._id });
    assert(
      attemptsAfter === attemptsBefore,
      "identity verification does not create an exam attempt",
    );
  } finally {
    if (createdIds.length) {
      await IdentityVerification.deleteMany({ studentId: { $in: createdIds } });
      await IdentityAuditEvent.deleteMany({ studentId: { $in: createdIds } });
      await User.deleteMany({ _id: { $in: createdIds } });
    }
  }

  console.log("\nIdentity gate checks passed.");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
