import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { IDENTITY_AUDIT_TYPES } from "@/lib/identity/audit-types";

const IdentityAuditEventSchema = new Schema(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    assessmentId: {
      type: Schema.Types.ObjectId,
      ref: "Assessment",
      default: null,
    },
    type: {
      type: String,
      enum: IDENTITY_AUDIT_TYPES,
      required: true,
    },
    /** Short decision code only. Never an embedding, image, or distance. */
    outcome: {
      type: String,
      default: "",
      maxlength: 64,
    },
  },
  { timestamps: true },
);

IdentityAuditEventSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 30 },
);

export type IdentityAuditEventDocument = InferSchemaType<
  typeof IdentityAuditEventSchema
> & { _id: mongoose.Types.ObjectId };

export const IdentityAuditEvent: Model<IdentityAuditEventDocument> =
  mongoose.models.IdentityAuditEvent ||
  mongoose.model<IdentityAuditEventDocument>(
    "IdentityAuditEvent",
    IdentityAuditEventSchema,
  );
