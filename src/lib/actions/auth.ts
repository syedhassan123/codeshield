"use server";

import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth, homeForRole, signIn, signOut } from "@/lib/auth";
import { ActionError } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import {
  createServerOp,
  debugError,
  debugLog,
  isVerboseDebugEnabled,
  maskEmail,
  maskId,
} from "@/lib/debug";
import {
  authFlowLog,
  issueEmailOtp,
  issuePasswordResetOtpByEmail,
  issueRegistrationOtpByEmail,
  PASSWORD_RESET_REQUEST_MESSAGE,
  resetPasswordWithOtp,
  verifyRegistrationOtpByEmail,
} from "@/lib/otp/service";
import { recordIdentityAudit } from "@/lib/identity/audit";
import {
  FACE_IDENTITY_VERSION,
  IDENTITY_COPY,
  MAX_IDENTITY_IMAGE_BYTES,
} from "@/lib/identity/constants";
import { inspectEnrollmentImage } from "@/lib/identity/inspect";
import { persistIdentityPhoto } from "@/lib/identity/persist";
import { User } from "@/models/User";
import type { UserRole } from "@/types/user";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(2),
});

const registrationOtpSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
});

const registrationEmailSchema = z.object({
  email: z.string().email(),
});

const passwordResetEmailSchema = z.object({
  email: z.string().email(),
});

const passwordResetConfirmSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
  password: z.string().min(6, "Password must be at least 6 characters."),
  confirmPassword: z.string().min(6, "Password must be at least 6 characters."),
});

export type AuthActionState = {
  error?: string;
  success?: string;
};

function toAuthError(error: unknown) {
  if (error instanceof ActionError) return { error: error.message };
  if (error instanceof Error) return { error: error.message };
  return { error: "Something went wrong." };
}

function flowLog(tag: string, message: string) {
  if (!isVerboseDebugEnabled()) return;
  console.log(`[${tag}] ${message}`);
}

function isDuplicateKey(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: number }).code === 11000
  );
}

export async function loginAction(
  _prev: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const op = createServerOp({
    domain: "AUTH",
    operation: "LOGIN_ACTION",
    source: "SERVER-ACTION",
  });

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    op.fail("invalid login form");
    return { error: "Enter a valid email and password." };
  }

  flowLog("LOGIN", "Credentials authentication started");
  debugLog("AUTH", "login_action_start", {
    email: maskEmail(parsed.data.email),
  });

  try {
    await connectDB();
    const user = await User.findOne({
      email: parsed.data.email.toLowerCase(),
    });

    if (user) {
      const valid = await bcrypt.compare(
        parsed.data.password,
        user.passwordHash,
      );
      if (valid && user.emailVerified === false) {
        op.fail("email_not_verified");
        await issueEmailOtp(user._id.toString(), "registration");
        redirect(
          `/verify-otp?purpose=registration&email=${encodeURIComponent(user.email)}`,
        );
      }
    }

    const role = (user?.role as UserRole | undefined) || "student";
    const redirectTo = homeForRole(role);

    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      op.fail(error, { reason: "auth_error" });
      return { error: "Invalid email or password." };
    }
    throw error;
  }

  op.success({ email: maskEmail(parsed.data.email) });
  return {};
}

export async function registerAction(
  _prev: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const op = createServerOp({
    domain: "AUTH",
    operation: "REGISTER_ACTION",
    source: "SERVER-ACTION",
  });

  const parsed = registerSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    name: formData.get("name") || String(formData.get("email")).split("@")[0],
  });

  if (!parsed.success) {
    op.fail("invalid register form");
    return { error: "Check your details and try again." };
  }

  const consent = formData.get("identityConsent");
  const photo = formData.get("profilePhoto");
  if (consent !== "on" && consent !== "true") {
    op.fail("identity_consent_missing");
    return { error: IDENTITY_COPY.consentRequired };
  }
  if (!(photo instanceof File) || photo.size <= 0) {
    op.fail("identity_photo_missing");
    return { error: IDENTITY_COPY.missingPhoto };
  }
  if (photo.size > MAX_IDENTITY_IMAGE_BYTES) {
    op.fail("identity_photo_too_large");
    return { error: IDENTITY_COPY.oversized };
  }

  flowLog("REGISTER", "Account creation started");
  debugLog("AUTH", "register_action_start", {
    email: maskEmail(parsed.data.email),
    role: "STUDENT",
  });

  try {
    await connectDB();
    const existing = await op.runMongo("check existing user", () =>
      User.findOne({
        email: parsed.data.email.toLowerCase(),
      }),
    );
    if (existing) {
      op.fail("email already exists");
      return { error: "An account with this email already exists." };
    }

    const photoBytes = Buffer.from(await photo.arrayBuffer());
    const inspected = await inspectEnrollmentImage(photoBytes);
    if (!inspected.ok) {
      op.fail("identity_enrollment_rejected");
      return { error: inspected.message };
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    let createdId = "";
    try {
      await persistIdentityPhoto({
        jpeg: inspected.jpeg,
        persist: async (storageKey) => {
          const created = await op.runMongo("create user", () =>
            User.create({
              email: parsed.data.email.toLowerCase(),
              passwordHash,
              name: parsed.data.name,
              role: "student",
              status: "active",
              emailVerified: false,
              avatar: parsed.data.name
                .split(" ")
                .map((part) => part[0])
                .join("")
                .slice(0, 2)
                .toUpperCase(),
              profilePhotoStorageKey: storageKey,
              faceIdentityTemplate: inspected.descriptor,
              faceIdentityVersion: FACE_IDENTITY_VERSION,
              identityEnrollmentStatus: "enrolled",
            }),
          );
          createdId = created._id.toString();
        },
      });
    } catch (error) {
      if (isDuplicateKey(error)) {
        op.fail("email already exists");
        return { error: "An account with this email already exists." };
      }
      throw error;
    }

    flowLog("REGISTER", "Account created");

    await recordIdentityAudit({
      studentId: createdId,
      type: "IDENTITY_ENROLLMENT_COMPLETED",
      outcome: "enrolled",
    }).catch(() => undefined);

    await issueEmailOtp(createdId, "registration");

    flowLog("AUTH", "Registration session NOT created");
    flowLog("AUTH", "Redirecting to OTP verification");
    op.success({ email: maskEmail(parsed.data.email) });

    redirect(
      `/verify-otp?purpose=registration&email=${encodeURIComponent(parsed.data.email.toLowerCase())}&registered=1`,
    );
  } catch (error) {
    if (error instanceof AuthError) {
      op.fail(error, { reason: "register_failed" });
      return { error: "Registration failed. Please try again." };
    }
    throw error;
  }
}

export async function demoLoginAction(role: UserRole) {
  const op = createServerOp({
    domain: "AUTH",
    operation: "DEMO_LOGIN",
    source: "SERVER-ACTION",
  });
  debugLog("AUTH", "demo_login", { role: role.toUpperCase() });

  const allowDemo =
    process.env.ALLOW_DEMO_LOGIN === "true" ||
    (process.env.NODE_ENV !== "production" &&
      process.env.ALLOW_DEMO_LOGIN !== "false");
  if (!allowDemo) {
    op.fail("demo login disabled");
    throw new ActionError("Demo login is disabled.");
  }

  const demos: Record<UserRole, { email: string; password: string }> = {
    admin: { email: "admin@codeshield.ai", password: "password123" },
    student: { email: "rohan@codeshield.edu", password: "password123" },
    interviewer: { email: "kabir@codeshield.ai", password: "password123" },
  };

  const creds = demos[role];
  try {
    await connectDB();
    await User.findOneAndUpdate(
      { email: creds.email },
      { $set: { emailVerified: true } },
    );
    await signIn("credentials", {
      email: creds.email,
      password: creds.password,
      redirectTo: homeForRole(role),
    });
  } catch (error) {
    throw error;
  }

  op.success({ role: role.toUpperCase(), email: maskEmail(creds.email) });
}

/** Login OTP is disabled — registration OTP only. */
export async function sendOtpAction() {
  return {
    error: "Login OTP is not required. Sign in with your email and password.",
  };
}

/** Send / resend registration OTP (no Auth.js session). */
export async function sendRegistrationOtpAction(raw: unknown) {
  const op = createServerOp({
    domain: "AUTH",
    operation: "SEND_REGISTRATION_OTP",
    source: "SERVER-ACTION",
  });

  try {
    const parsed = registrationEmailSchema.safeParse(raw);
    if (!parsed.success) {
      return { error: "Enter a valid email address." };
    }

    await connectDB();
    const result = await issueRegistrationOtpByEmail(parsed.data.email);
    op.success({
      delivered: result.delivered,
      mode: result.mode,
      reused: "reused" in result ? result.reused : false,
    });

    let message = "We've sent a verification code to your email.";
    if ("reused" in result && result.reused) {
      message = "A code was already sent. Please wait before requesting another.";
    } else if (result.delivered) {
      message = "We've sent a verification code to your email.";
    }

    return {
      success: true as const,
      expiresAt: result.expiresAt,
      resendAvailableAt: result.resendAvailableAt,
      delivered: result.delivered,
      message,
    };
  } catch (error) {
    op.fail(error);
    return toAuthError(error);
  }
}

/** Login OTP is disabled — registration OTP only. */
export async function verifyOtpAction(_raw: unknown) {
  return {
    // const op = createServerOp({
    //   domain: "AUTH",
    //   operation: "SEND_OTP",
    //   source: "SERVER-ACTION",
    // });
  
    // try {
    //   const session = await auth();
    //   op.auth(session?.user);
    //   if (!session?.user?.id) {
    //     op.denied("unauthenticated");
    //     return { error: "You must be signed in." };
    //   }
    //   if (session.user.otpVerified) {
    //     op.success({ alreadyVerified: true });
    //     return { success: true, alreadyVerified: true as const };
    //   }
  
    //   op.allowed("send otp");
    //   await connectDB();
    //   const result = await issueEmailOtp(session.user.id, "login");
    //   op.success({
    //     delivered: result.delivered,
    //     mode: result.mode,
    //     reused: "reused" in result ? result.reused : false,
    //   });
  
    //   let message =
    //     "Verification code generated. Check server logs if SMTP is not configured (dev).";
    //   if ("reused" in result && result.reused) {
    //     message = "A code was already sent. Please wait before requesting another.";
    //   } else if (result.delivered) {
    //     message = "Verification code sent to your email.";
    //   }
  
    //   return {
    //     success: true as const,
    //     expiresAt: result.expiresAt,
    //     resendAvailableAt: result.resendAvailableAt,
    //     delivered: result.delivered,
    //     message,
    //   };
    // } catch (error) {
    //   op.fail(error);
    //   return toAuthError(error);
    // }
    error: "Login OTP is not required. Sign in with your email and password.",
  };
}

/**
 * Verify registration OTP — sets emailVerified=true.
 * Does NOT create an Auth.js session. Redirects to login.
 */
export async function verifyRegistrationOtpAction(raw: unknown) {
  const op = createServerOp({
    domain: "AUTH",
    operation: "VERIFY_REGISTRATION_OTP",
    source: "SERVER-ACTION",
  });

  try {
    const parsed = registrationOtpSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        error:
          parsed.error.issues[0]?.message ||
          "Enter a valid email and 6-digit code.",
      };
    }

    authFlowLog("OTP", "Registration verification started");
    await connectDB();
    await verifyRegistrationOtpByEmail(parsed.data.email, parsed.data.code);

    authFlowLog("OTP", "Registration verification SUCCESS");
    flowLog("AUTH", "Registration session NOT created");
    flowLog("AUTH", "Redirecting to login");

    op.success({
      email: maskEmail(parsed.data.email),
      redirectTo: "/?verified=1",
    });

    return {
      success: true as const,
      message: "Email verified successfully. Please log in to continue.",
      redirectTo: "/?verified=1",
    };
  } catch (error) {
    op.fail(error);
    return toAuthError(error);
  }
}

/** @deprecated Use verifyOtpAction — kept as alias during transition. */
export async function completeOtpAction() {
  return { error: "Enter the verification code from your email." };
}

export async function completeFaceAction() {
  const op = createServerOp({
    domain: "AUTH",
    operation: "COMPLETE_FACE",
    source: "SERVER-ACTION",
  });
  const session = await auth();
  op.auth(session?.user);

  if (!session?.user) {
    op.denied("unauthenticated");
    return { error: "Not authenticated" };
  }

  // Face is optional (exam/proctoring). It must not gate normal login.
  op.allowed();
  try {
    await connectDB();
    await op.runMongo("set faceVerifiedAt", () =>
      User.findByIdAndUpdate(session.user.id, {
        faceVerifiedAt: new Date(),
      }),
    );
    op.success({ id: maskId(session.user.id) });
    return { success: true, redirectTo: homeForRole(session.user.role) };
  } catch (error) {
    op.fail(error);
    debugError("completeFaceAction failed", error);
    return { error: "Face verification update failed." };
  }
}

export async function requestPasswordResetAction(raw: unknown) {
  const op = createServerOp({
    domain: "AUTH",
    operation: "REQUEST_PASSWORD_RESET",
    source: "SERVER-ACTION",
  });

  try {
    const parsed = passwordResetEmailSchema.safeParse(raw);
    if (!parsed.success) {
      return { error: "Enter a valid email address." };
    }

    await connectDB();
    const result = await issuePasswordResetOtpByEmail(parsed.data.email);
    op.success({
      issued: result.issued,
      email: maskEmail(parsed.data.email),
    });

    return {
      success: true as const,
      message: PASSWORD_RESET_REQUEST_MESSAGE,
    };
  } catch (error) {
    if (
      error instanceof ActionError &&
      error.message.startsWith("Too many OTP requests")
    ) {
      op.fail(error);
      return { error: error.message };
    }
    op.fail(error);
    return {
      success: true as const,
      message: PASSWORD_RESET_REQUEST_MESSAGE,
    };
  }
}

export async function confirmPasswordResetAction(raw: unknown) {
  const op = createServerOp({
    domain: "AUTH",
    operation: "CONFIRM_PASSWORD_RESET",
    source: "SERVER-ACTION",
  });

  try {
    const parsed = passwordResetConfirmSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        error:
          parsed.error.issues[0]?.message ||
          "Check the code and password, then try again.",
      };
    }
    if (parsed.data.password !== parsed.data.confirmPassword) {
      return { error: "Passwords do not match." };
    }

    await connectDB();
    await resetPasswordWithOtp(
      parsed.data.email,
      parsed.data.code,
      parsed.data.password,
    );

    op.success({
      email: maskEmail(parsed.data.email),
      redirectTo: "/?reset=1",
    });

    return {
      success: true as const,
      message: "Password updated. Please sign in with your new password.",
      redirectTo: "/?reset=1",
    };
  } catch (error) {
    op.fail(error);
    return toAuthError(error);
  }
}

export async function logoutAction() {
  const op = createServerOp({
    domain: "AUTH",
    operation: "LOGOUT",
    source: "SERVER-ACTION",
  });
  const session = await auth();
  op.auth(session?.user);
  debugLog("AUTH", "logout_start");
  await signOut({ redirectTo: "/" });
  op.success();
}
