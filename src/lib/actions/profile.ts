"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionError, requireStudent } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { createServerOp } from "@/lib/debug";
import { User } from "@/models/User";

const updateStudentProfileSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  course: z.string().trim().max(120).optional().default(""),
  year: z.string().trim().max(40).optional().default(""),
});

function toError(error: unknown) {
  if (error instanceof ActionError) {
    return { error: error.message };
  }
  if (error instanceof z.ZodError) {
    return { error: error.issues[0]?.message || "Invalid input." };
  }
  return { error: "Request failed." };
}

export async function updateStudentProfileAction(raw: unknown) {
  const op = createServerOp({
    domain: "SESSION",
    operation: "STUDENT_UPDATE",
    source: "SERVER-ACTION",
  });

  try {
    const session = await requireStudent();
    op.auth(session.user);
    const data = updateStudentProfileSchema.parse(raw);
    await connectDB();
    const user = await User.findOne({
      _id: session.user.id,
      role: "student",
    });
    if (!user) throw new ActionError("Account not found.");

    user.name = data.name;
    user.course = data.course;
    user.year = data.year;
    await user.save();

    revalidatePath("/student/profile");
    revalidatePath("/student");
    return op.respond({ success: true });
  } catch (error) {
    op.fail(error);
    return toError(error);
  }
}
