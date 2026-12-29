/**
 * Delete Attempt lifecycle checks.
 *
 * Run: npx tsx --env-file=.env.local scripts/verify-delete-attempt.ts
 */
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { deleteAttemptForAdmin, deleteResultForAttempt } from "../src/lib/admin/data-lifecycle";
import { ActionError } from "../src/lib/auth-guards";
import { connectDB } from "../src/lib/db";
import { finalizeAttempt } from "../src/lib/exam/finalize";
import { getStorageProvider } from "../src/lib/storage";
import { Answer } from "../src/models/Answer";
import { Assessment } from "../src/models/Assessment";
import { Attempt } from "../src/models/Attempt";
import { Certificate } from "../src/models/Certificate";
import { CodingSubmission } from "../src/models/CodingSubmission";
import { ExamRecording } from "../src/models/ExamRecording";
import { ProctoringReview } from "../src/models/ProctoringReview";
import { Result } from "../src/models/Result";
import { SecurityEvent } from "../src/models/SecurityEvent";
import { User } from "../src/models/User";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

function recordingsRoot() {
  return (
    process.env.RECORDINGS_DIR ||
    path.join(process.cwd(), ".data", "recordings")
  );
}

async function main() {
  const action = fs.readFileSync("src/lib/actions/admin-data.ts", "utf8");
  assert(action.includes("deleteAttemptAdminAction"), "explicit delete attempt action exists");
  assert(action.includes("requireAdmin"), "delete attempt action is behind requireAdmin");
  assert(!action.includes("resetAdminAttemptAction"), "reset attempt action stays removed");
  assert(
    fs.readFileSync("src/components/admin/admin-results-client.tsx", "utf8").includes(
      "Delete Attempt",
    ),
    "admin results UI labels the action Delete Attempt",
  );

  await connectDB();

  const stamp = new mongoose.Types.ObjectId().toString();
  const email = `delete-attempt-${stamp}@codeshield.test`;
  const user = await User.create({
    email,
    passwordHash: "not-a-real-hash",
    name: "Delete Attempt Fixture",
    role: "student",
    status: "active",
  });
  const assessment = await Assessment.create({
    code: `DEL-ATT-${stamp.slice(-8)}`,
    title: "Delete Attempt Fixture",
    type: "mixed",
    category: "Programming",
    difficulty: "easy",
    status: "draft",
    durationMin: 30,
    totalMarks: 10,
    createdBy: user._id,
  });

  const attemptIds: mongoose.Types.ObjectId[] = [];

  try {
    await expectMissingAttempt();
    await expectBasicDelete(user._id, assessment._id, attemptIds);
    await expectCertificateGuard(user._id, assessment._id, attemptIds);
    await expectDeleteResultKeepsAttempt(user._id, assessment._id, attemptIds);
    console.log("\nDelete attempt verification: PASS");
  } finally {
    if (attemptIds.length) {
      const scope = { attemptId: { $in: attemptIds } };
      await Certificate.deleteMany(scope);
      await Answer.deleteMany(scope);
      await CodingSubmission.deleteMany(scope);
      await ProctoringReview.deleteMany(scope);
      await SecurityEvent.deleteMany(scope);
      await ExamRecording.deleteMany(scope);
      await Result.deleteMany(scope);
      await Attempt.deleteMany({ _id: { $in: attemptIds } });
    }
    await Assessment.deleteOne({ _id: assessment._id });
    await User.deleteOne({ _id: user._id });
    await mongoose.disconnect();
  }
}

async function expectMissingAttempt() {
  let missing: unknown;
  try {
    await deleteAttemptForAdmin(new mongoose.Types.ObjectId().toString());
  } catch (error) {
    missing = error;
  }
  assert(missing instanceof ActionError, "missing attempt returns a controlled error");

  let invalid: unknown;
  try {
    await deleteAttemptForAdmin("not-an-id");
  } catch (error) {
    invalid = error;
  }
  assert(invalid instanceof ActionError, "invalid attempt id returns a controlled error");
}

async function makeAttempt(
  studentId: mongoose.Types.ObjectId,
  assessmentId: mongoose.Types.ObjectId,
  attemptIds: mongoose.Types.ObjectId[],
) {
  const attempt = await Attempt.create({
    studentId,
    assessmentId,
    status: "submitted",
    startedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    submittedAt: new Date(),
    durationMin: 30,
    questionIds: [],
    assessmentTitle: "Delete Attempt Fixture",
    totalMarks: 10,
  });
  attemptIds.push(attempt._id);
  return attempt;
}

async function expectBasicDelete(
  studentId: mongoose.Types.ObjectId,
  assessmentId: mongoose.Types.ObjectId,
  attemptIds: mongoose.Types.ObjectId[],
) {
  const attempt = await makeAttempt(studentId, assessmentId, attemptIds);
  const other = await makeAttempt(studentId, assessmentId, attemptIds);
  const questionId = new mongoose.Types.ObjectId();
  const before = await Attempt.countDocuments();

  const result = await Result.create({
    attemptId: attempt._id,
    studentId,
    assessmentId,
    assessmentTitle: "Delete Attempt Fixture",
    objectiveScore: 1,
    objectiveMaxMarks: 1,
    subjectiveScore: 0,
    subjectiveMaxMarks: 0,
    codingScore: 0,
    codingMaxMarks: 0,
    subjectivePendingCount: 0,
    finalScore: 1,
    totalMarks: 1,
    evaluationStatus: "completed",
    questions: [],
    submittedAt: new Date(),
    finalizedReason: "submitted",
  });
  attempt.resultId = result._id;
  await attempt.save();

  await Answer.create({
    attemptId: attempt._id,
    studentId,
    questionId,
    selectedOptionKey: "A",
  });
  await Answer.create({
    attemptId: other._id,
    studentId,
    questionId,
    selectedOptionKey: "B",
  });
  await CodingSubmission.create({
    studentId,
    attemptId: attempt._id,
    assessmentId,
    questionId,
    language: "javascript",
    sourceCode: "function fixture() { return 1; }",
    kind: "submit",
    status: "accepted",
    finalized: true,
  });
  await CodingSubmission.create({
    studentId,
    attemptId: other._id,
    assessmentId,
    questionId,
    language: "javascript",
    sourceCode: "function other() { return 2; }",
    kind: "submit",
    status: "accepted",
    finalized: true,
  });
  await ProctoringReview.create({
    attemptId: attempt._id,
    version: 1,
    decision: "CLEARED",
    reviewerId: studentId,
    reviewedAt: new Date(),
  });
  await SecurityEvent.create({
    attemptId: attempt._id,
    userId: studentId,
    assessmentId,
    eventType: "TAB_SWITCH",
    severity: "LOW",
    timestamp: new Date(),
  });
  await SecurityEvent.create({
    attemptId: other._id,
    userId: studentId,
    assessmentId,
    eventType: "TAB_SWITCH",
    severity: "LOW",
    timestamp: new Date(),
  });

  const storage = await getStorageProvider();
  const storageKey = `exams/${attempt._id.toString()}/delete-attempt-test.bin`;
  if (storage.name === "local") {
    const full = path.join(recordingsRoot(), storageKey);
    await fs.promises.mkdir(path.dirname(full), { recursive: true });
    await fs.promises.writeFile(full, "fixture");
  }
  await ExamRecording.create({
    attemptId: attempt._id,
    userId: studentId,
    assessmentId,
    storageKey,
    storageProvider: storage.name,
    mimeType: "application/octet-stream",
    startedAt: new Date(),
    endedAt: new Date(),
    status: "READY",
  });

  const blocked = await ExamRecording.create({
    attemptId: other._id,
    userId: studentId,
    assessmentId,
    storageKey: `exams/${other._id.toString()}/kept.bin`,
    storageProvider: storage.name === "local" ? "s3" : "local",
    mimeType: "application/octet-stream",
    startedAt: new Date(),
    endedAt: new Date(),
    status: "READY",
  });

  let storageFailure: unknown;
  try {
    await deleteAttemptForAdmin(other._id.toString());
  } catch (error) {
    storageFailure = error;
  }
  assert(
    storageFailure instanceof ActionError,
    "storage provider mismatch blocks deletion",
  );
  assert(await Attempt.findById(other._id), "mismatched recording leaves the attempt in place");

  blocked.storageProvider = storage.name;
  await blocked.save();

  const outcome = await deleteAttemptForAdmin(attempt._id.toString());
  assert(outcome.deletedAttemptId === attempt._id.toString(), "delete returns the attempt id");
  assert(!(await Attempt.findById(attempt._id)), "attempt document is removed");
  assert(!(await Result.findById(result._id)), "related result is removed");
  assert((await Answer.countDocuments({ attemptId: attempt._id })) === 0, "attempt answers are removed");
  assert(
    (await Answer.countDocuments({ attemptId: other._id })) === 1,
    "another attempt's answers stay",
  );
  assert(
    (await CodingSubmission.countDocuments({ attemptId: attempt._id })) === 0,
    "attempt coding submissions are removed",
  );
  assert(
    (await CodingSubmission.countDocuments({ attemptId: other._id })) === 1,
    "another attempt's coding submissions stay",
  );
  assert(
    (await ProctoringReview.countDocuments({ attemptId: attempt._id })) === 0,
    "proctoring review is removed",
  );
  assert(
    (await SecurityEvent.countDocuments({ attemptId: attempt._id })) === 0,
    "attempt security events are removed",
  );
  assert(
    (await SecurityEvent.countDocuments({ attemptId: other._id })) === 1,
    "another attempt's security events stay",
  );
  assert(
    (await ExamRecording.countDocuments({ attemptId: attempt._id })) === 0,
    "recording metadata is removed",
  );
  if (storage.name === "local") {
    const full = path.join(recordingsRoot(), storageKey);
    let exists = true;
    try {
      await fs.promises.access(full);
    } catch {
      exists = false;
    }
    assert(!exists, "local recording file is removed");
  }
  const after = await Attempt.countDocuments();
  assert(after === before - 1, "attempt count decreases by one");
  assert(await Attempt.findById(other._id), "a different attempt is not deleted");
}

async function expectCertificateGuard(
  studentId: mongoose.Types.ObjectId,
  assessmentId: mongoose.Types.ObjectId,
  attemptIds: mongoose.Types.ObjectId[],
) {
  const attempt = await makeAttempt(studentId, assessmentId, attemptIds);
  const result = await Result.create({
    attemptId: attempt._id,
    studentId,
    assessmentId,
    assessmentTitle: "Delete Attempt Fixture",
    objectiveScore: 1,
    objectiveMaxMarks: 1,
    subjectiveScore: 0,
    subjectiveMaxMarks: 0,
    codingScore: 0,
    codingMaxMarks: 0,
    subjectivePendingCount: 0,
    finalScore: 1,
    totalMarks: 1,
    evaluationStatus: "completed",
    questions: [],
    submittedAt: new Date(),
    finalizedReason: "submitted",
  });
  const certificate = await Certificate.create({
    studentId,
    resultId: result._id,
    attemptId: attempt._id,
    assessmentId,
    assessmentTitle: "Delete Attempt Fixture",
    score: 80,
    passThreshold: 60,
    certificateSerial: `CERT-DEL-${attempt._id.toString()}`,
    issuedAt: new Date(),
    status: "issued",
  });

  let blocked: unknown;
  try {
    await deleteAttemptForAdmin(attempt._id.toString());
  } catch (error) {
    blocked = error;
  }
  assert(blocked instanceof ActionError, "issued certificate blocks delete attempt");
  assert(await Attempt.findById(attempt._id), "blocked delete keeps the attempt");
  assert(await Result.findById(result._id), "blocked delete keeps the result");

  certificate.status = "revoked";
  certificate.revokedAt = new Date();
  await certificate.save();

  await deleteAttemptForAdmin(attempt._id.toString());
  assert(!(await Attempt.findById(attempt._id)), "revoked certificate allows attempt deletion");
  assert(!(await Result.findById(result._id)), "result is removed after the certificate is revoked");
  const kept = await Certificate.findById(certificate._id).lean();
  assert(kept?.status === "revoked", "revoked certificate remains for verification");
}

async function expectDeleteResultKeepsAttempt(
  studentId: mongoose.Types.ObjectId,
  assessmentId: mongoose.Types.ObjectId,
  attemptIds: mongoose.Types.ObjectId[],
) {
  const attempt = await makeAttempt(studentId, assessmentId, attemptIds);
  const result = await Result.create({
    attemptId: attempt._id,
    studentId,
    assessmentId,
    assessmentTitle: "Delete Attempt Fixture",
    objectiveScore: 1,
    objectiveMaxMarks: 1,
    subjectiveScore: 0,
    subjectiveMaxMarks: 0,
    codingScore: 0,
    codingMaxMarks: 0,
    subjectivePendingCount: 0,
    finalScore: 1,
    totalMarks: 1,
    evaluationStatus: "completed",
    questions: [],
    submittedAt: new Date(),
    finalizedReason: "submitted",
  });
  attempt.resultId = result._id;
  await attempt.save();

  await deleteResultForAttempt(attempt._id.toString());
  const kept = await Attempt.findById(attempt._id).lean();
  assert(kept, "delete result still keeps the attempt");
  assert(!kept?.resultId, "delete result clears attempt.resultId");
  assert(kept?.resultDeletedAt, "delete result marks the attempt so viewing cannot recreate it");
  assert(!(await Result.findById(result._id)), "delete result still removes the result");

  const live = await Attempt.findById(attempt._id);
  assert(live, "attempt still exists after result deletion");
  await finalizeAttempt(live!, "submitted");
  assert(
    !(await Result.findOne({ attemptId: attempt._id })),
    "finalize after admin result deletion does not recreate a Result",
  );
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
