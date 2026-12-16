/**
 * Download the face-api weights used for 1:1 identity enrollment.
 * Detection + 68-point alignment + 128-d recognition only.
 * Age, gender, and expression models are intentionally not downloaded.
 */
import { mkdir, writeFile } from "fs/promises";
import path from "path";

const BASE =
  "https://raw.githubusercontent.com/vladmandic/face-api/master/model/";
const dest = path.join(process.cwd(), "assets", "face-identity");
const manifests = [
  "ssd_mobilenetv1_model-weights_manifest.json",
  "face_landmark_68_model-weights_manifest.json",
  "face_recognition_model-weights_manifest.json",
];

async function download(name) {
  const response = await fetch(BASE + name);
  if (!response.ok) {
    throw new Error(`Failed to download ${name}: ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(path.join(dest, name), bytes);
  console.log(`saved ${name} (${bytes.length} bytes)`);
  return bytes;
}

await mkdir(dest, { recursive: true });
const seen = new Set();
for (const manifestName of manifests) {
  const raw = await download(manifestName);
  const manifest = JSON.parse(raw.toString("utf8"));
  const groups = Array.isArray(manifest) ? manifest : [manifest];
  for (const group of groups) {
    for (const weightPath of group.paths ?? []) {
      if (seen.has(weightPath)) continue;
      seen.add(weightPath);
      await download(weightPath);
    }
  }
}
console.log("face identity models ready");
