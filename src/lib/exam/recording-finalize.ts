import mongoose from "mongoose";
import { Attempt } from "@/models/Attempt";
import { ExamRecording } from "@/models/ExamRecording";

/** Client upload window after an explicit submit. Do not mark FAILED inside this window. */
export const STALE_RECORDING_GRACE_MS = 15 * 60 * 1000;

export const STALE_RECORDING_ERROR =
  "Recording was still open after the attempt closed.";

export const EXPIRED_RECORDING_ERROR =
  "Attempt closed before recording upload completed.";

/**
 * When an *expired* attempt is closed, leftover RECORDING/UPLOADING rows must
 * not stay active indefinitely. READY rows are never touched.
 *
 * Explicit student submit does not call this: the client uploads (or marks a
 * real upload/stop failure) before finalizeAttempt("submitted").
 */
export async function abandonIncompleteRecordings(
  attemptId: mongoose.Types.ObjectId,
): Promise<number> {
  const result = await ExamRecording.updateMany(
    {
      attemptId,
      status: { $in: ["RECORDING", "UPLOADING"] },
    },
    {
      $set: {
        status: "FAILED",
        endedAt: new Date(),
        errorMessage: EXPIRED_RECORDING_ERROR,
      },
    },
  );
  return result.modifiedCount ?? 0;
}

/**
 * Correct leftover RECORDING/UPLOADING rows on terminal attempts after the
 * upload grace period. Does not delete files or READY/FAILED rows.
 */
export async function reconcileStaleRecordingsForClosedAttempts(
  limit = 200,
): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_RECORDING_GRACE_MS);
  const open = await ExamRecording.find({
    status: { $in: ["RECORDING", "UPLOADING"] },
  })
    .select("attemptId")
    .limit(limit)
    .lean();

  if (!open.length) return 0;

  const attemptIds = [
    ...new Set(open.map((row) => row.attemptId.toString())),
  ].map((id) => new mongoose.Types.ObjectId(id));

  const closed = await Attempt.find({
    _id: { $in: attemptIds },
    status: { $in: ["submitted", "expired"] },
    submittedAt: { $ne: null, $lte: cutoff },
  }).select("_id");

  if (!closed.length) return 0;

  const result = await ExamRecording.updateMany(
    {
      attemptId: { $in: closed.map((attempt) => attempt._id) },
      status: { $in: ["RECORDING", "UPLOADING"] },
    },
    {
      $set: {
        status: "FAILED",
        endedAt: new Date(),
        errorMessage: STALE_RECORDING_ERROR,
      },
    },
  );

  return result.modifiedCount ?? 0;
}
