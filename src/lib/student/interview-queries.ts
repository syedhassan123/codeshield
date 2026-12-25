import mongoose from "mongoose";
import {
  formatInterviewDate,
  formatInterviewDateTime,
} from "@/lib/interviewer/format";
import { isValidObjectId } from "@/lib/interviewer/queries";
import { Interview } from "@/models/Interview";
import type { InterviewStatus, InterviewType } from "@/types/interview";

const INTERVIEWER_FIELDS = "name";

export type SerializedStudentInterview = {
  id: string;
  title: string;
  type: InterviewType;
  interviewerName: string;
  formattedDate: string;
  formattedTime: string;
  durationMin: number;
  scheduledAt: string;
  status: InterviewStatus;
  displayStatus: string;
  meetingUrl: string | null;
  isJoinable: boolean;
};

function interviewWindowEnd(scheduledAt: Date, durationMin: number) {
  return new Date(scheduledAt).getTime() + durationMin * 60 * 1000;
}

export function studentInterviewDisplayStatus(input: {
  status: InterviewStatus;
  scheduledAt: Date;
  durationMin: number;
  now?: number;
}) {
  const now = input.now ?? Date.now();
  if (input.status === "cancelled") return "Cancelled";
  if (input.status === "completed") return "Completed";
  if (input.status === "in_progress") return "In Progress";
  const start = new Date(input.scheduledAt).getTime();
  const end = interviewWindowEnd(input.scheduledAt, input.durationMin);
  if (now < start) return "Upcoming";
  if (now <= end) return "Joinable";
  return "Missed";
}

export function isStudentInterviewJoinable(input: {
  status: InterviewStatus;
  scheduledAt: Date;
  durationMin: number;
  now?: number;
}) {
  const now = input.now ?? Date.now();
  if (input.status === "in_progress") return true;
  if (input.status !== "scheduled") return false;
  const start = new Date(input.scheduledAt).getTime();
  const end = interviewWindowEnd(input.scheduledAt, input.durationMin);
  return now >= start && now <= end;
}

type InterviewLean = {
  _id: mongoose.Types.ObjectId;
  title: string;
  type: InterviewType;
  scheduledAt: Date;
  durationMin: number;
  status: InterviewStatus;
  meetingUrl?: string | null;
  interviewerId:
    | { name: string }
    | mongoose.Types.ObjectId;
};

function serializeStudentInterview(doc: InterviewLean): SerializedStudentInterview {
  const interviewer =
    doc.interviewerId instanceof mongoose.Types.ObjectId
      ? null
      : doc.interviewerId;
  const formatted = formatInterviewDateTime(doc.scheduledAt);
  const [, formattedTime = ""] = formatted.split(" · ");
  const status = doc.status;

  return {
    id: doc._id.toString(),
    title: doc.title,
    type: doc.type,
    interviewerName: interviewer?.name ?? "Interviewer",
    formattedDate: formatInterviewDate(doc.scheduledAt),
    formattedTime,
    durationMin: doc.durationMin,
    scheduledAt: new Date(doc.scheduledAt).toISOString(),
    status,
    displayStatus: studentInterviewDisplayStatus({
      status,
      scheduledAt: doc.scheduledAt,
      durationMin: doc.durationMin,
    }),
    meetingUrl: doc.meetingUrl ?? null,
    isJoinable: isStudentInterviewJoinable({
      status,
      scheduledAt: doc.scheduledAt,
      durationMin: doc.durationMin,
    }),
  };
}

export async function listStudentInterviews(
  studentId: string,
): Promise<SerializedStudentInterview[]> {
  const docs = await Interview.find({
    candidateId: new mongoose.Types.ObjectId(studentId),
  })
    .sort({ scheduledAt: -1 })
    .populate("interviewerId", INTERVIEWER_FIELDS)
    .lean<InterviewLean[]>();

  return docs.map(serializeStudentInterview);
}

export async function countStudentInterviews(studentId: string) {
  return Interview.countDocuments({
    candidateId: new mongoose.Types.ObjectId(studentId),
    status: { $ne: "cancelled" },
  });
}

export async function getStudentUpcomingInterviews(
  studentId: string,
  limit = 4,
): Promise<SerializedStudentInterview[]> {
  const docs = await Interview.find({
    candidateId: new mongoose.Types.ObjectId(studentId),
    status: { $in: ["scheduled", "in_progress"] },
  })
    .sort({ scheduledAt: 1 })
    .populate("interviewerId", INTERVIEWER_FIELDS)
    .lean<InterviewLean[]>();

  return docs
    .map(serializeStudentInterview)
    .filter((interview) => interview.displayStatus !== "Missed")
    .slice(0, limit);
}

export async function getStudentInterview(
  interviewId: string,
  studentId: string,
): Promise<SerializedStudentInterview | null> {
  if (!isValidObjectId(interviewId)) {
    return null;
  }

  const doc = await Interview.findOne({
    _id: interviewId,
    candidateId: new mongoose.Types.ObjectId(studentId),
  })
    .populate("interviewerId", INTERVIEWER_FIELDS)
    .lean<InterviewLean>();

  if (!doc) {
    return null;
  }

  return serializeStudentInterview(doc);
}

export function partitionStudentInterviews(interviews: SerializedStudentInterview[]) {
  const upcoming = interviews
    .filter(
      (item) =>
        item.status === "in_progress" ||
        (item.status === "scheduled" && item.displayStatus !== "Missed"),
    )
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const past = interviews
    .filter(
      (item) =>
        item.status === "completed" ||
        item.status === "cancelled" ||
        item.displayStatus === "Missed",
    )
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));

  return { upcoming, past };
}
