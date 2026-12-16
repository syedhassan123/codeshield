/**
 * Time identity model load and warm face analysis.
 * Prints durations and face counts only. Never prints a descriptor.
 *
 * Run: npx tsx scripts/benchmark-identity-runtime.ts
 */
import sharp from "sharp";
import { normalizeIdentityImage } from "../src/lib/identity/image";
import {
  analyzeIdentityImage,
  identityRuntimeBackend,
  prepareIdentityRuntime,
  profileIdentityImage,
} from "../src/lib/identity/engine";

const PORTRAIT_URL =
  "https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/obama.jpg";
const OTHER_URL =
  "https://raw.githubusercontent.com/ageitgey/face_recognition/master/examples/biden.jpg";

function seconds(ms: number) {
  return `${(ms / 1000).toFixed(2)}s`;
}

async function download(url: string) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not download sample portrait (${response.status}).`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  const [firstBytes, secondBytes] = await Promise.all([
    download(PORTRAIT_URL),
    download(OTHER_URL),
  ]);

  const decodeStarted = performance.now();
  const decoded = await sharp(firstBytes).rotate().jpeg().toBuffer();
  const imageDecodeMs = performance.now() - decodeStarted;
  const meta = await sharp(decoded).metadata();

  const normalized = await normalizeIdentityImage(firstBytes);
  if (!normalized.ok) throw new Error(normalized.message);
  const normalizedMeta = await sharp(normalized.jpeg).metadata();
  const other = await normalizeIdentityImage(secondBytes);
  if (!other.ok) throw new Error(other.message);

  const initStarted = performance.now();
  await prepareIdentityRuntime();
  const coldModelInitMs = performance.now() - initStarted;

  const warmStarted = performance.now();
  const warm = await analyzeIdentityImage(decoded);
  const warmSameMs = performance.now() - warmStarted;

  const differentStarted = performance.now();
  const different = await analyzeIdentityImage(
    await sharp(secondBytes).rotate().jpeg().toBuffer(),
  );
  const warmDifferentMs = performance.now() - differentStarted;

  const productionStarted = performance.now();
  const production = await analyzeIdentityImage(normalized.jpeg);
  const warmProductionSameMs = performance.now() - productionStarted;

  const productionOtherStarted = performance.now();
  const productionOther = await analyzeIdentityImage(other.jpeg);
  const warmProductionDifferentMs = performance.now() - productionOtherStarted;

  const stages = await profileIdentityImage(normalized.jpeg);

  console.log(
    JSON.stringify(
      {
        backend: identityRuntimeBackend(),
        imageDecode: seconds(imageDecodeMs),
        coldModelInit: seconds(coldModelInitMs),
        warmSamePerson: seconds(warmSameMs),
        warmDifferentPerson: seconds(warmDifferentMs),
        warmProductionSamePerson: seconds(warmProductionSameMs),
        warmProductionDifferentPerson: seconds(warmProductionDifferentMs),
        input: {
          sample: `${meta.width}x${meta.height}`,
          productionNormalized: `${normalizedMeta.width}x${normalizedMeta.height}`,
        },
        stagesOnProductionImage: {
          modelInit: seconds(stages.modelInitMs),
          imageDecode: seconds(stages.imageDecodeMs),
          faceDetection: seconds(stages.faceDetectionMs),
          landmarkAndDescriptor: seconds(stages.landmarkAndDescriptorMs),
          total: seconds(stages.totalMs),
          faceCount: stages.faceCount,
          descriptorLength: stages.descriptorLength,
        },
        faceCounts: {
          warm: warm.faceCount,
          different: different.faceCount,
          production: production.faceCount,
          productionDifferent: productionOther.faceCount,
        },
        descriptorLengths: {
          warm: warm.descriptor?.length ?? 0,
          different: different.descriptor?.length ?? 0,
          production: production.descriptor?.length ?? 0,
        },
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Benchmark failed.");
  process.exit(1);
});
