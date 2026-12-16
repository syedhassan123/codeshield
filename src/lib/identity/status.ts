import { FACE_IDENTITY_VERSION } from "@/lib/identity/constants";

export function isCurrentIdentityEnrollment(user: {
  role?: string | null;
  identityEnrollmentStatus?: string | null;
  faceIdentityVersion?: string | null;
} | null | undefined) {
  return Boolean(
    user &&
      user.role === "student" &&
      user.identityEnrollmentStatus === "enrolled" &&
      user.faceIdentityVersion === FACE_IDENTITY_VERSION,
  );
}
