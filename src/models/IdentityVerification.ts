import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const IdentityVerificationSchema = new Schema(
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
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["passed", "consumed", "void"],
      required: true,
    },
    verifiedAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    voidedAt: {
      type: Date,
      default: null,
    },
    method: {
      type: String,
      required: true,
    },
    /** Records that anti-spoof liveness was not part of this check. */
    liveness: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

IdentityVerificationSchema.index({
  studentId: 1,
  assessmentId: 1,
  status: 1,
  expiresAt: 1,
});
IdentityVerificationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 },
);

export type IdentityVerificationDocument = InferSchemaType<
  typeof IdentityVerificationSchema
> & { _id: mongoose.Types.ObjectId };

export const IdentityVerification: Model<IdentityVerificationDocument> =
  mongoose.models.IdentityVerification ||
  mongoose.model<IdentityVerificationDocument>(
    "IdentityVerification",
    IdentityVerificationSchema,
  );
