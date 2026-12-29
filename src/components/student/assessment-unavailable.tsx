import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  STUDENT_ASSESSMENT_ACCESS_MESSAGES,
  type StudentAssessmentAccessReason,
} from "@/lib/exam/access";

export function AssessmentUnavailable({
  reason,
}: {
  reason: StudentAssessmentAccessReason;
}) {
  const message = STUDENT_ASSESSMENT_ACCESS_MESSAGES[reason];

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background">
      <div className="card-soft p-8 max-w-lg w-full text-center">
        <h1 className="font-display font-bold text-2xl">{message}</h1>
        <p className="text-sm text-muted-foreground mt-3">
          If you believe this is a mistake, contact your administrator.
        </p>
        <Button asChild className="mt-6">
          <Link href="/student/assessments">Back to assessments</Link>
        </Button>
      </div>
    </div>
  );
}
