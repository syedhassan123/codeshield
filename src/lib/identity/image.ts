import sharp from "sharp";
import {
  IDENTITY_COPY,
  MAX_ANALYSIS_EDGE_PX,
  MAX_IDENTITY_IMAGE_BYTES,
  MIN_IMAGE_EDGE_PX,
} from "@/lib/identity/constants";

export type ImageRejectionCode =
  | "unsupported-type"
  | "oversized"
  | "corrupt"
  | "too-small";

export type NormalizedIdentityImage =
  | {
      ok: true;
      jpeg: Buffer;
      width: number;
      height: number;
    }
  | {
      ok: false;
      code: ImageRejectionCode;
      message: string;
    };

function reject(code: ImageRejectionCode, message: string): NormalizedIdentityImage {
  return { ok: false, code, message };
}

export function sniffIdentityImageType(bytes: Buffer) {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "jpeg" as const;
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png" as const;
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp" as const;
  }
  return null;
}

/**
 * Decode, strip metadata, and re-encode a private JPEG.
 * Face detection runs on this buffer. Nothing is written to /public.
 */
export async function normalizeIdentityImage(
  bytes: Buffer,
): Promise<NormalizedIdentityImage> {
  if (!bytes?.length) {
    return reject("corrupt", IDENTITY_COPY.corrupt);
  }
  if (bytes.length > MAX_IDENTITY_IMAGE_BYTES) {
    return reject("oversized", IDENTITY_COPY.oversized);
  }
  if (!sniffIdentityImageType(bytes)) {
    return reject("unsupported-type", IDENTITY_COPY.unsupported);
  }

  try {
    const source = sharp(bytes, {
      failOn: "error",
      limitInputPixels: 20_000_000,
      animated: false,
    });
    const meta = await source.metadata();
    if (!meta.width || !meta.height) {
      return reject("corrupt", IDENTITY_COPY.corrupt);
    }
    if (meta.width < MIN_IMAGE_EDGE_PX || meta.height < MIN_IMAGE_EDGE_PX) {
      return reject("too-small", IDENTITY_COPY.tooSmall);
    }

    const jpeg = await sharp(bytes, {
      failOn: "error",
      limitInputPixels: 20_000_000,
      animated: false,
    })
      .rotate()
      .resize({
        width: MAX_ANALYSIS_EDGE_PX,
        height: MAX_ANALYSIS_EDGE_PX,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 85 })
      .toBuffer();

    const out = await sharp(jpeg).metadata();
    if (!out.width || !out.height) {
      return reject("corrupt", IDENTITY_COPY.corrupt);
    }
    return { ok: true, jpeg, width: out.width, height: out.height };
  } catch {
    return reject("corrupt", IDENTITY_COPY.corrupt);
  }
}

export function decodeBase64IdentityImage(payload: string):
  | { ok: true; bytes: Buffer }
  | { ok: false; message: string } {
  const trimmed = payload.trim();
  if (!trimmed) return { ok: false, message: IDENTITY_COPY.corrupt };
  const base64 = trimmed.includes(",")
    ? trimmed.slice(trimmed.indexOf(",") + 1)
    : trimmed;
  if (base64.length > 8_000_000) {
    return { ok: false, message: IDENTITY_COPY.oversized };
  }
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) return { ok: false, message: IDENTITY_COPY.corrupt };
  if (bytes.length > MAX_IDENTITY_IMAGE_BYTES) {
    return { ok: false, message: IDENTITY_COPY.oversized };
  }
  return { ok: true, bytes };
}
