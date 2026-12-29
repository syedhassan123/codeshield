import mongoose from "mongoose";
import { ActionError } from "@/lib/auth-guards";
import { debugLog } from "@/lib/debug";
import { getStorageProvider } from "@/lib/storage";
import { Answer } from "@/models/Answer";
import { Attempt } from "@/models/Attempt";
import { Certificate } from "@/models/Certificate";
import { CodingSubmission } from "@/models/CodingSubmission";
import { ExamRecording } from "@/models/ExamRecording";
import { ProctoringReview } from "@/models/ProctoringReview";
import { Result } from "@/models/Result";
import { SecurityEvent } from "@/models/SecurityEvent";

export async function assertNoActiveCertificateForAttempt(
  attemptId: string,
  target: "result" | "attempt" = "result",
) {
  const cert = await Certificate.findOne({ attemptId }).lean();
  if (cert && cert.status === "issued") {
    throw new ActionError(
      target === "attempt"
        ? "Revoke the certificate before deleting this attempt."
        : "Revoke the certificate before deleting this result.",
    );
  }
}

/** Removes Result row only; retains Attempt, SecurityEvents, and ProctoringReview. */
export async function deleteResultForAttempt(attemptId: string) {
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ActionError("Attempt not found.");
  }
  const attemptOid = new mongoose.Types.ObjectId(attemptId);

  await assertNoActiveCertificateForAttempt(attemptId);

  const attempt = await Attempt.findById(attemptOid);
  if (!attempt) {
    throw new ActionError("Attempt not found.");
  }

  const result = await Result.findOne({ attemptId: attemptOid });
  if (!result) {
    throw new ActionError("No result exists for this attempt.");
  }

  await result.deleteOne();
  attempt.resultId = null;
  attempt.resultDeletedAt = new Date();
  await attempt.save();

  return { deletedResultId: result._id.toString() };
}

/**
 * Permanently removes one Attempt and the working records that belong only
 * to it. Issued certificates block deletion. Revoked certificates stay so
 * public verification can still report that serial as revoked.
 *
 * SecurityEvents are deleted with the attempt. Dashboard and recent-alert
 * queries count events without joining Attempt, so retaining them would keep
 * a deleted attempt visible in admin analytics.
 */
export async function deleteAttemptForAdmin(attemptId: string) {
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ActionError("Attempt not found.");
  }
  const attemptOid = new mongoose.Types.ObjectId(attemptId);

  debugLog("ATTEMPT", "ADMIN_ATTEMPT_DELETE_STARTED", { attemptId });

  await assertNoActiveCertificateForAttempt(attemptId, "attempt");

  const attempt = await Attempt.findById(attemptOid).select("_id").lean();
  if (!attempt) {
    throw new ActionError("Attempt not found.");
  }

  const recordings = await ExamRecording.find({ attemptId: attemptOid })
    .select("storageKey storageProvider")
    .lean();

  if (recordings.length) {
    const storage = await getStorageProvider();
    for (const recording of recordings) {
      if (recording.storageProvider !== storage.name) {
        throw new ActionError(
          `Recording is stored on ${recording.storageProvider}, but this server is using ${storage.name}. The attempt was not deleted.`,
        );
      }
      try {
        await storage.deleteObject(recording.storageKey);
      } catch (error) {
        debugLog("ATTEMPT", "ADMIN_ATTEMPT_DELETE_FAILED", {
          attemptId,
          stage: "recording-storage",
          message: error instanceof Error ? error.message : "storage delete failed",
        });
        throw new ActionError(
          "Recording storage could not be deleted. The attempt was not deleted.",
        );
      }
    }
  }

  const scope = { attemptId: attemptOid };
  const [answers, coding, reviews, events, recordingDocs, results] =
    await Promise.all([
      Answer.deleteMany(scope),
      CodingSubmission.deleteMany(scope),
      ProctoringReview.deleteMany(scope),
      SecurityEvent.deleteMany(scope),
      ExamRecording.deleteMany(scope),
      Result.deleteMany(scope),
    ]);

  const removed = await Attempt.deleteOne({ _id: attemptOid });
  if (removed.deletedCount !== 1) {
    debugLog("ATTEMPT", "ADMIN_ATTEMPT_DELETE_FAILED", {
      attemptId,
      stage: "attempt-document",
    });
    throw new ActionError(
      "Related records were removed, but the attempt document could not be deleted. Retry the deletion.",
    );
  }

  const outcome = {
    deletedAttemptId: attemptId,
    resultsDeleted: results.deletedCount,
    answersDeleted: answers.deletedCount,
    codingSubmissionsDeleted: coding.deletedCount,
    proctoringReviewsDeleted: reviews.deletedCount,
    securityEventsDeleted: events.deletedCount,
    recordingsDeleted: recordingDocs.deletedCount,
  };
  debugLog("ATTEMPT", "ADMIN_ATTEMPT_DELETE_COMPLETED", outcome);
  return outcome;
}
