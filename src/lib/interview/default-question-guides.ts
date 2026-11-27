import type { InterviewType } from "@/types/interview";

/**
 * Seeds questionGuide on interview create when admin leaves the field empty.
 * Persisted on the Interview document — never read as a runtime UI fallback.
 */
export const DEFAULT_INTERVIEW_QUESTION_GUIDES: Record<InterviewType, string[]> =
  {
    HR: [
      "Tell us briefly about yourself.",
      "Why are you interested in this role?",
      "Describe a challenge you overcame at work or school.",
      "How do you handle disagreements with teammates?",
      "What are your expectations for this role?",
    ],
    Technical: [
      "Walk us through a project you're proud of.",
      "Explain a technical decision you would make differently today.",
      "How do you approach debugging an unfamiliar issue?",
      "Describe your experience with the stack relevant to this role.",
      "What trade-offs would you consider for scalability vs delivery speed?",
    ],
    Coding: [
      "Briefly introduce your programming background.",
      "Explain your approach before writing code.",
      "Talk through time and space complexity for your solution.",
      "How would you test this solution?",
      "What edge cases would you consider?",
    ],
  };

export function resolveQuestionGuideForCreate(
  type: InterviewType,
  provided?: string[],
): string[] {
  if (provided && provided.length > 0) {
    return provided;
  }
  return [...DEFAULT_INTERVIEW_QUESTION_GUIDES[type]];
}
