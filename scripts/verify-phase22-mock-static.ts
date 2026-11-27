/**
 * Phase 22 static checks: production mock removal + admin lifecycle hooks.
 *
 * Run: npx tsx scripts/verify-phase22-mock-static.ts
 */
import fs from "node:fs";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

function read(rel: string) {
  return fs.readFileSync(rel, "utf8");
}

function main() {
  const room = read("src/app/interviewer/room/[id]/room-client.tsx");
  assert(!room.includes("mock-data"), "interview room does not import mock-data");
  assert(room.includes("questionGuide"), "interview room uses per-interview questionGuide");
  assert(!room.includes('tab === "code"'), "decorative code tab removed");

  const interview = read("src/models/Interview.ts");
  assert(interview.includes("questionGuide"), "Interview model stores questionGuide");
  assert(
    interview.includes("interviewerSessionNotes"),
    "Interview model stores session notes",
  );

  const profile = read("src/app/student/profile/page.tsx");
  assert(profile.includes("getStudentDashboardData"), "profile uses dashboard stats");
  assert(!profile.includes('value="14"'), "hardcoded profile KPI removed");

  const attempt = read("src/components/admin/admin-attempt-lifecycle.tsx");
  assert(attempt.includes("deleteAdminResultAction"), "admin attempt delete result UI");
  assert(!attempt.includes("resetAdminAttemptAction"), "reset attempt UI removed");
  assert(
    !read("src/lib/actions/admin-data.ts").includes("resetAdminAttemptAction"),
    "reset attempt action removed",
  );

  const lifecycle = read("src/lib/admin/data-lifecycle.ts");
  assert(
    lifecycle.includes("assertNoActiveCertificateForAttempt"),
    "certificate guard on destructive attempt ops",
  );
  assert(
    lifecycle.includes("deleteAttemptForAdmin"),
    "delete attempt helper removes the attempt",
  );
  assert(
    lifecycle.includes("SecurityEvent.deleteMany"),
    "attempt-scoped security events are deleted with the attempt",
  );

  const results = read("src/components/admin/admin-results-client.tsx");
  assert(results.includes("Delete Attempt"), "results rows offer Delete Attempt");
  assert(
    results.includes("deleteAttemptAdminAction"),
    "results rows call the explicit delete attempt action",
  );
  assert(
    read("src/lib/actions/admin-data.ts").includes("requireAdmin"),
    "admin data actions require an admin session",
  );

  const coding = read("src/app/student/coding/page.tsx");
  assert(coding.includes("mockCodingProblems"), "deferred practice coding unchanged");

  const shell = read("src/app/student/layout.tsx");
  assert(
    shell.includes("// { href: \"/student/coding\"") ||
      !shell.includes('href: "/student/coding"'),
    "student coding nav stays hidden",
  );

  console.log("\nPhase 22 mock/static verification: PASS");
}

main();
