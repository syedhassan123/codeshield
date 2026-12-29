import { existsSync } from "node:fs";
import path from "node:path";

const PREFIX = "[IDENTITY_RUNTIME]";

const MODEL_FILES = [
  "ssd_mobilenetv1_model-weights_manifest.json",
  "ssd_mobilenetv1_model.bin",
  "face_landmark_68_model-weights_manifest.json",
  "face_landmark_68_model.bin",
  "face_recognition_model-weights_manifest.json",
  "face_recognition_model.bin",
] as const;

const WASM_FILES = [
  "tfjs-backend-wasm.wasm",
  "tfjs-backend-wasm-simd.wasm",
  "tfjs-backend-wasm-threaded-simd.wasm",
] as const;

export type IdentityInitSource = "warmup" | "request";

function existsSafe(filePath: string) {
  try {
    return existsSync(filePath);
  } catch {
    return false;
  }
}

function sanitizeText(value: string) {
  return value
    .replace(/(mongodb(\+srv)?:\/\/)[^\s"'\\]+/gi, "$1[redacted]")
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]+/gi, "$1[redacted]")
    .replace(
      /(api[_-]?key|secret|token|password|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi,
      "$1=[redacted]",
    )
    .slice(0, 400);
}

export function sanitizeIdentityError(error: unknown) {
  if (error instanceof Error) {
    const codeValue =
      "code" in error &&
      (typeof error.code === "string" || typeof error.code === "number")
        ? String(error.code)
        : null;
    return {
      errorName: error.name || "Error",
      errorMessage: sanitizeText(error.message || ""),
      errorCode: codeValue,
    };
  }
  return {
    errorName: "UnknownError",
    errorMessage: sanitizeText(String(error)),
    errorCode: null,
  };
}

export function identityRuntimeSnapshot(backend?: string | null) {
  const cwd = process.cwd();
  const modelDir = path
    .join(cwd, "assets", "face-identity")
    .replace(/\\/g, "/");
  const shimPath = path.join(cwd, "src/lib/identity/tfjs-cpu-shim.cjs");
  const wasmDir = path.join(
    cwd,
    "node_modules",
    "@tensorflow",
    "tfjs-backend-wasm",
    "dist",
  );

  return {
    node: process.version,
    env: process.env.NODE_ENV || "unknown",
    runtime: process.env.NEXT_RUNTIME || "nodejs",
    cwd,
    modelDir,
    modelFiles: Object.fromEntries(
      MODEL_FILES.map((file) => [file, existsSafe(path.join(modelDir, file))]),
    ),
    shimPath,
    shimExists: existsSafe(shimPath),
    wasmDir,
    wasmFiles: Object.fromEntries(
      WASM_FILES.map((file) => [file, existsSafe(path.join(wasmDir, file))]),
    ),
    backend: backend ?? null,
  };
}

export function logIdentityRuntime(
  event: string,
  details: Record<string, unknown>,
) {
  try {
    console.error(`${PREFIX} ${event} ${JSON.stringify(details)}`);
  } catch {
    // Diagnostics must never interrupt identity initialization.
  }
}

export function logIdentityRuntimeFailure(
  stage: string,
  error: unknown,
  extra: Record<string, unknown> = {},
) {
  try {
    const backend =
      typeof extra.backend === "string" || extra.backend === null
        ? extra.backend
        : null;
    logIdentityRuntime("FAIL", {
      stage,
      ...sanitizeIdentityError(error),
      ...identityRuntimeSnapshot(backend),
      ...extra,
    });
  } catch {
    // Diagnostics must never interrupt identity initialization.
  }
}
