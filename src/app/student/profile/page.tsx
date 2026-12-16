import { PageHeader } from "@/components/ui/page-header";
import { StudentProfileClient } from "@/components/student/student-profile-client";
import { connectDB } from "@/lib/db";
import { getStudentDashboardData } from "@/lib/student/dashboard-queries";
import { requirePageRole } from "@/lib/safe-auth";
import { isCurrentIdentityEnrollment } from "@/lib/identity/status";
import { User } from "@/models/User";

export const dynamic = "force-dynamic";

export default async function StudentProfilePage() {
  const session = await requirePageRole(["student"]);

  let name = session.user.name || "Student";
  let email = session.user.email || "";
  let course = "";
  let year = "";
  let identityEnrolled = false;
  let stats = {
    assessmentsTaken: 0,
    codingSolved: 0,
    interviews: 0,
    certificates: 0,
  };

  try {
    await connectDB();
    const user = await User.findById(session.user.id).lean();
    if (user) {
      name = user.name;
      email = user.email;
      course = user.course ?? "";
      year = user.year ?? "";
      identityEnrolled = isCurrentIdentityEnrollment(user);
    }
    const dashboard = await getStudentDashboardData(session.user.id);
    stats = dashboard.stats;
  } catch {
    // fall back to session + zeros
  }

  return (
    <div>
      <PageHeader
        title="My Profile"
        description="Account information and achievements."
      />
      <StudentProfileClient
        name={name}
        email={email}
        course={course}
        year={year}
        identityEnrolled={identityEnrolled}
        stats={stats}
      />
    </div>
  );
}
