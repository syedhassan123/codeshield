export type StudentAssessmentCardKind =
  | "available"
  | "scheduled"
  | "in_progress"
  | "completed"
  | "unavailable";

export type StudentAssessmentCardState = {
  kind: StudentAssessmentCardKind;
  badge: string;
  cta: string | null;
  href: string | null;
};

export function studentAssessmentCardState(input: {
  assessmentId: string;
  assessmentStatus: string;
  scheduledAt: string | Date | null;
  attemptStatus: "not_started" | "in_progress" | "completed";
  inProgressAttemptId?: string;
  latestResultAttemptId?: string;
}): StudentAssessmentCardState {
  const now = Date.now();
  const scheduledAt = input.scheduledAt
    ? new Date(input.scheduledAt).getTime()
    : null;

  if (input.attemptStatus === "in_progress" && input.inProgressAttemptId) {
    return {
      kind: "in_progress",
      badge: "In progress",
      cta: "Resume Assessment",
      href: `/student/exam/session/${input.inProgressAttemptId}`,
    };
  }

  if (input.attemptStatus === "completed") {
    return {
      kind: "completed",
      badge: "Completed",
      cta: "View Result",
      href: input.latestResultAttemptId
        ? `/student/exam/result/${input.latestResultAttemptId}`
        : `/student/exam/${input.assessmentId}`,
    };
  }

  if (input.assessmentStatus === "scheduled") {
    if (scheduledAt && scheduledAt > now) {
      return {
        kind: "scheduled",
        badge: "Scheduled",
        cta: null,
        href: null,
      };
    }
    return {
      kind: "unavailable",
      badge: "Unavailable",
      cta: null,
      href: null,
    };
  }

  if (scheduledAt && scheduledAt > now) {
    return {
      kind: "scheduled",
      badge: "Scheduled",
      cta: null,
      href: null,
    };
  }

  if (input.assessmentStatus !== "published") {
    return {
      kind: "unavailable",
      badge: "Unavailable",
      cta: null,
      href: null,
    };
  }

  return {
    kind: "available",
    badge: "Available",
    cta: "Start Assessment",
    href: `/student/exam/${input.assessmentId}`,
  };
}
