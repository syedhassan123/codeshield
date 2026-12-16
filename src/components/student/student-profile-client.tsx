"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateStudentProfileAction } from "@/lib/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { StatCard } from "@/components/ui/stat-card";
import { initials } from "@/lib/utils";

export function StudentProfileClient({
  name,
  email,
  course,
  year,
  identityEnrolled = false,
  stats,
}: {
  name: string;
  email: string;
  course: string;
  year: string;
  identityEnrolled?: boolean;
  stats: {
    assessmentsTaken: number;
    codingSolved: number;
    interviews: number;
    certificates: number;
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name, course, year });
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const educationLine = [course, year].filter(Boolean).join(" · ");

  const save = () => {
    setError("");
    startTransition(async () => {
      const res = await updateStudentProfileAction(form);
      if ("error" in res && res.error) {
        setError(res.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <div>
      <div className="card-soft mb-6 p-6">
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full gradient-primary text-xl font-bold text-white">
            {initials(name)}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="font-display text-2xl font-bold break-words">{name}</h2>
            <p className="text-sm text-muted-foreground break-all">{email}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Identity enrolled: {identityEnrolled ? "Yes" : "No"}
            </p>
            {educationLine ? (
              <p className="mt-1 text-sm text-muted-foreground">{educationLine}</p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Add course and year in Edit Profile.
              </p>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => {
              setForm({ name, course, year });
              setError("");
              setOpen(true);
            }}
          >
            Edit Profile
          </Button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard label="Assessments" value={String(stats.assessmentsTaken)} />
        <StatCard label="Coding" value={String(stats.codingSolved)} />
        <StatCard label="Interviews" value={String(stats.interviews)} />
        <StatCard label="Certificates" value={String(stats.certificates)} />
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Edit profile"
        description="Update your display name and education details."
      >
        <div className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="profile-name">Name</Label>
            <Input
              id="profile-name"
              value={form.name}
              onChange={(e) =>
                setForm((f) => ({ ...f, name: e.target.value }))
              }
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="profile-course">Course</Label>
            <Input
              id="profile-course"
              value={form.course}
              onChange={(e) =>
                setForm((f) => ({ ...f, course: e.target.value }))
              }
              placeholder="e.g. B.Tech CSE"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="profile-year">Year</Label>
            <Input
              id="profile-year"
              value={form.year}
              onChange={(e) =>
                setForm((f) => ({ ...f, year: e.target.value }))
              }
              placeholder="e.g. Year 3"
            />
          </div>
          {error ? (
            <p className="text-sm font-semibold text-danger">{error}</p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={pending} onClick={save}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
