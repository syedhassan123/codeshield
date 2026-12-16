/**
 * Confirm identity model manifests, binaries, and the runtime directory.
 * Exits 1 when any required file is missing. Does not load TensorFlow.
 *
 * Run: npx tsx scripts/verify-identity-model-assets.ts
 */
import { readFile } from "fs/promises";
import path from "path";
import { stat } from "fs/promises";
import {
  FaceIdentityModelError,
  assertIdentityModelAssets,
  faceIdentityModelDir,
  requiredIdentityModelFiles,
} from "../src/lib/identity/model-assets";

async function main() {
  const configPath = path.join(process.cwd(), "next.config.ts");
  const config = await readFile(configPath, "utf8");
  if (!config.includes("outputFileTracingIncludes")) {
    throw new Error(
      "next.config.ts does not declare outputFileTracingIncludes for identity models.",
    );
  }
  if (!config.includes("./assets/face-identity/**/*")) {
    throw new Error(
      "next.config.ts does not include ./assets/face-identity/**/* in the production file trace.",
    );
  }
  if (!config.includes("./node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm")) {
    throw new Error(
      "next.config.ts does not include the TensorFlow WASM binaries in the production file trace.",
    );
  }

  try {
    await requiredIdentityModelFiles(path.join(process.cwd(), "assets", "missing-face-identity"));
    throw new Error("A missing model directory did not fail the asset check.");
  } catch (error) {
    if (!(error instanceof FaceIdentityModelError)) throw error;
  }

  const { dir, files } = await assertIdentityModelAssets();
  if (dir !== faceIdentityModelDir()) {
    throw new Error("Identity model directory did not resolve to the runtime path.");
  }

  const present: string[] = [];
  for (const file of files) {
    const full = path.join(dir, file);
    const info = await stat(full);
    if (!info.isFile() || info.size <= 0) {
      throw new Error(`Identity model file is empty or not a file: ${file}`);
    }
    present.push(`${file} (${info.size} bytes)`);
  }

  const wasmDir = path.join(
    process.cwd(),
    "node_modules",
    "@tensorflow",
    "tfjs-backend-wasm",
    "dist",
  );
  const wasmFiles = [
    "tfjs-backend-wasm.wasm",
    "tfjs-backend-wasm-simd.wasm",
    "tfjs-backend-wasm-threaded-simd.wasm",
  ];
  const wasmPresent: string[] = [];
  for (const file of wasmFiles) {
    const info = await stat(path.join(wasmDir, file));
    if (!info.isFile() || info.size <= 0) {
      throw new Error(`TensorFlow WASM binary is missing: ${file}`);
    }
    wasmPresent.push(`${file} (${info.size} bytes)`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        runtimeDir: dir,
        files: present,
        wasmDir,
        wasmFiles: wasmPresent,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  if (error instanceof FaceIdentityModelError) {
    console.error(
      "Identity verification is temporarily unavailable. Required model files are missing at " +
        faceIdentityModelDir(),
    );
  } else {
    console.error(error instanceof Error ? error.message : "Model asset check failed.");
  }
  process.exit(1);
});
