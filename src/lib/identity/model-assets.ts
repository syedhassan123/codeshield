import { access, readFile } from "fs/promises";
import path from "path";

/** Manifests face-api loads from disk. Age, gender, and expression nets are not included. */
export const IDENTITY_MODEL_MANIFESTS = [
  "ssd_mobilenetv1_model-weights_manifest.json",
  "face_landmark_68_model-weights_manifest.json",
  "face_recognition_model-weights_manifest.json",
] as const;

/**
 * Server inference weights. Resolved from the process working directory so a
 * traced production bundle can keep them beside the app, not under /public.
 */
export function faceIdentityModelDir() {
  return path.join(process.cwd(), "assets", "face-identity").replace(/\\/g, "/");
}

export class FaceIdentityModelError extends Error {
  constructor() {
    super("FACE_IDENTITY_MODELS_UNAVAILABLE");
    this.name = "FaceIdentityModelError";
  }
}

type ManifestEntry = { paths?: unknown };

function manifestBinaries(parsed: unknown) {
  if (!Array.isArray(parsed)) {
    throw new FaceIdentityModelError();
  }
  const bins: string[] = [];
  for (const entry of parsed as ManifestEntry[]) {
    if (!entry || !Array.isArray(entry.paths) || entry.paths.length === 0) {
      throw new FaceIdentityModelError();
    }
    for (const bin of entry.paths) {
      if (typeof bin !== "string" || !bin.endsWith(".bin")) {
        throw new FaceIdentityModelError();
      }
      bins.push(bin);
    }
  }
  if (bins.length === 0) {
    throw new FaceIdentityModelError();
  }
  return bins;
}

/** Manifests plus every binary those manifests name. */
export async function requiredIdentityModelFiles(dir = faceIdentityModelDir()) {
  const files = new Set<string>(IDENTITY_MODEL_MANIFESTS);
  for (const manifest of IDENTITY_MODEL_MANIFESTS) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(path.join(dir, manifest), "utf8"));
    } catch {
      throw new FaceIdentityModelError();
    }
    for (const bin of manifestBinaries(parsed)) {
      files.add(bin);
    }
  }
  return [...files];
}

/**
 * Fail closed when a required weight file is missing.
 * Callers must surface a controlled unavailable error, not a face decision.
 */
export async function assertIdentityModelAssets() {
  const dir = faceIdentityModelDir();
  let files: string[];
  try {
    files = await requiredIdentityModelFiles(dir);
  } catch (error) {
    if (error instanceof FaceIdentityModelError) throw error;
    throw new FaceIdentityModelError();
  }
  try {
    await Promise.all(files.map((file) => access(path.join(dir, file))));
  } catch {
    throw new FaceIdentityModelError();
  }
  return { dir, files };
}
