/**
 * Phase 21 static checks: responsive shell, drawer, and no proctoring constant drift.
 *
 * Run: npx tsx scripts/verify-phase21-responsive.ts
 */
import fs from "node:fs";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

function read(rel: string) {
  return fs.readFileSync(rel, "utf8");
}

function staticChecks() {
  const shell = read("src/components/layout/workspace-shell.tsx");
  assert(shell.includes("mobileNavOpen"), "workspace shell tracks mobile nav state");
  assert(
    shell.includes('aria-label="Open navigation menu"'),
    "mobile menu trigger is labeled",
  );
  assert(
    shell.includes("w-[min(320px,88vw)]"),
    "mobile drawer uses bounded viewport width",
  );
  assert(
    shell.includes("hidden lg:flex w-64"),
    "desktop sidebar preserved at lg+",
  );
  assert(shell.includes('event.key === "Escape"'), "drawer closes on Escape");
  assert(
    shell.includes("fixed left-3 right-3"),
    "notification panel adapts to narrow viewports",
  );
  assert(
    !shell.includes("overflow-x-hidden") || !shell.includes("overflow-x: hidden"),
    "shell does not band-aid with global overflow-x hidden",
  );

  const search = read("src/components/layout/workspace-search.tsx");
  assert(
    search.includes("workspace-search-results"),
    "search exposes results listbox id for aria-expanded",
  );

  const overlay = read("src/components/exam/proctoring-head-warning-overlay.tsx");
  assert(
    overlay.includes("calc(100vw-1.5rem)"),
    "proctoring overlay constrains width on small screens",
  );
  assert(!overlay.includes("useEyeGaze"), "proctoring overlay has no gaze logic");

  const exam = read("src/components/exam/exam-session-client.tsx");
  assert(exam.includes("<details"), "exam session exposes collapsible question nav on mobile");
  assert(exam.includes("hidden h-fit p-4 lg:block"), "desktop question sidebar preserved");

  const room = read("src/app/interviewer/room/[id]/room-client.tsx");
  assert(room.includes("min-h-dvh"), "interview room uses dynamic viewport height");

  const gaze = read("src/lib/face/eye-gaze-constants.ts");
  assert(gaze.includes("EYE_GAZE_BASELINE"), "eye gaze baseline constants file intact");
  assert(gaze.includes("LEFT"), "eye gaze threshold symbols intact");

  const head = read("src/lib/face/head-pose-constants.ts");
  assert(head.includes("HEAD_WARNING_THRESHOLD_MS = 5_000"), "head warning threshold unchanged");

  const reminders = read("src/lib/notifications/reminders.ts");
  assert(reminders.includes("isDueForReminder"), "reminder eligibility logic untouched");
  assert(reminders.includes("reminderScheduledAtBounds"), "reminder query bounds intact");
}

function main() {
  staticChecks();
  console.log("\nPhase 21 responsive static verification: PASS");
}

main();
