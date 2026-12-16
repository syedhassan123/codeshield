"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";
import {
  demoLoginAction,
  loginAction,
  registerAction,
  type AuthActionState,
} from "@/lib/actions/auth";
import type { UserRole } from "@/types/user";
import {
  IdentityNotice,
  IdentityPhotoPicker,
} from "@/components/identity/identity-photo-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const initial: AuthActionState = {};

export function AuthPanel({
  verifiedBanner = false,
  resetBanner = false,
}: {
  verifiedBanner?: boolean;
  resetBanner?: boolean;
}) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [loginState, loginFormAction, loginPending] = useActionState(
    loginAction,
    initial,
  );
  const [registerState, registerFormAction, registerPending] = useActionState(
    registerAction,
    initial,
  );
  const [demoPending, startDemo] = useTransition();
  const [showPassword, setShowPassword] = useState(false);
  const error = mode === "signin" ? loginState.error : registerState.error;

  return (
    <div className="card-soft p-6 sm:p-8 shadow-elevated">
      <div className="flex gap-2 mb-6">
        <button
          type="button"
          onClick={() => setMode("signin")}
          className={cn(
            "flex-1 py-2.5 rounded-xl text-sm font-semibold transition",
            mode === "signin"
              ? "gradient-primary text-white shadow-glow"
              : "bg-muted text-muted-foreground",
          )}
        >
          Sign in
        </button>
        <button
          type="button"
          onClick={() => setMode("signup")}
          className={cn(
            "flex-1 py-2.5 rounded-xl text-sm font-semibold transition",
            mode === "signup"
              ? "gradient-primary text-white shadow-glow"
              : "bg-muted text-muted-foreground",
          )}
        >
          Create account
        </button>
      </div>

      <form
        action={mode === "signin" ? loginFormAction : registerFormAction}
        className="space-y-4"
      >
        {mode === "signup" && (
          <div>
            <label className="text-xs font-semibold text-muted-foreground">
              Full name
            </label>
            <Input
              name="name"
              placeholder="Your name"
              className="mt-1.5"
              required
            />
          </div>
        )}
        <div>
          <label className="text-xs font-semibold text-muted-foreground">
            Email
          </label>
          <div className="relative mt-1.5">
            <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              name="email"
              type="email"
              placeholder="you@university.edu"
              // defaultValue="demo@codeshield.ai"
              className="pl-9"
              required
            />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-muted-foreground">
              Password
            </label>
            <Link
              href="/forgot-password"
              className="text-xs font-semibold text-primary"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative mt-1.5">
            <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              name="password"
              type={showPassword ? "text" : "password"}
              placeholder="••••••••"
              // defaultValue="password123"
              className="pl-9 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {mode === "signup" && (
          <div className="space-y-3">
            <IdentityPhotoPicker inputName="profilePhoto" />
            <IdentityNotice />
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                name="identityConsent"
                required
                className="mt-0.5 rounded border-border"
              />
              <span>
                I understand this photo is used for pre-exam identity
                verification.
              </span>
            </label>
          </div>
        )}

        {mode === "signin" && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" className="rounded border-border" />
            Remember me
          </label>
        )}

        {verifiedBanner && mode === "signin" && !error && (
          <div className="text-xs font-semibold text-primary bg-primary-soft px-3 py-2 rounded-lg">
            Email verified successfully. Please log in to continue.
          </div>
        )}
        {resetBanner && mode === "signin" && !error && (
          <div className="text-xs font-semibold text-primary bg-primary-soft px-3 py-2 rounded-lg">
            Password updated. Sign in with your new password.
          </div>
        )}

        {error && (
          <div className="text-xs font-semibold text-danger bg-danger-soft px-3 py-2 rounded-lg">
            {error}
          </div>
        )}

        <Button
          type="submit"
          className="w-full"
          disabled={loginPending || registerPending}
        >
          {mode === "signup"
            ? registerPending
              ? "Creating account…"
              : "Create account"
            : loginPending
              ? "Signing in…"
              : "Sign in"}
        </Button>
      </form>

      {/* <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
        <div className="flex-1 h-px bg-border" />
        Or quick-login as demo
        <div className="flex-1 h-px bg-border" />
      </div>

      <div className="grid grid-cols-3 gap-2">
        {(["admin", "student", "interviewer"] as UserRole[]).map((role) => (
          <button
            key={role}
            type="button"
            disabled={demoPending}
            onClick={() => startDemo(() => demoLoginAction(role))}
            className="px-3 py-2.5 rounded-lg bg-primary-soft text-primary text-xs font-semibold capitalize transition hover:opacity-90"
          >
            {role === "admin" ? "Admin" : role === "student" ? "Student" : "Interviewer"}
          </button>
        ))}
      </div> */}

      <div className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="w-4 h-4 text-primary" />
        <span>Email verification required on registration</span>
      </div>
    </div>
  );
}
