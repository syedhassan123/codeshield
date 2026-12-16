import sharp from "sharp";
import { FACE_DESCRIPTOR_LENGTH, FACE_DETECTOR_MIN_CONFIDENCE } from "@/lib/identity/constants";
import type { FaceAnalysis } from "@/lib/identity/decision";
import {
  FaceIdentityModelError,
  assertIdentityModelAssets,
  faceIdentityModelDir,
} from "@/lib/identity/model-assets";
import { loadFaceApiRuntime, prepareWasmBackend } from "./tfjs-cpu-shim.cjs";

export { FaceIdentityModelError, faceIdentityModelDir };

type DisposableTensor = { dispose: () => void };

type DetectedFace = {
  score: number;
  box: { width: number; height: number };
};

type DescriptorFace = {
  descriptor: Float32Array;
  detection: DetectedFace;
};

type FaceTask = {
  then: (onFulfilled: (value: DetectedFace[]) => unknown) => Promise<unknown>;
  withFaceLandmarks: () => {
    withFaceDescriptors: () => Promise<DescriptorFace[]>;
  };
};

type FaceApiNamespace = {
  tf: {
    setBackend: (name: string) => Promise<boolean>;
    getBackend: () => string;
    ready: () => Promise<void>;
    tensor3d: (
      values: Float32Array,
      shape: [number, number, number],
      dtype?: string,
    ) => DisposableTensor;
  };
  nets: {
    ssdMobilenetv1: { loadFromDisk: (dir: string) => Promise<void> };
    faceLandmark68Net: { loadFromDisk: (dir: string) => Promise<void> };
    faceRecognitionNet: { loadFromDisk: (dir: string) => Promise<void> };
  };
  SsdMobilenetv1Options: new (options?: {
    minConfidence?: number;
    maxResults?: number;
  }) => unknown;
  detectAllFaces: (input: unknown, options?: unknown) => FaceTask;
};

/**
 * One runtime per server process. The promise is assigned before any await
 * so concurrent first requests share a single load. It holds model objects
 * only — never a student image or template.
 */
let loading: Promise<FaceApiNamespace> | null = null;
let activeBackend: "wasm" | "cpu" | null = null;

export function identityRuntimeBackend() {
  return activeBackend;
}

async function selectIdentityBackend(faceapi: FaceApiNamespace) {
  try {
    prepareWasmBackend();
    const ready = await faceapi.tf.setBackend("wasm");
    if (ready) {
      await faceapi.tf.ready();
      if (faceapi.tf.getBackend() === "wasm") {
        activeBackend = "wasm";
        return;
      }
    }
  } catch {
    // The pure JS CPU backend remains available on the same TensorFlow module.
  }
  const ready = await faceapi.tf.setBackend("cpu");
  if (!ready) throw new FaceIdentityModelError();
  await faceapi.tf.ready();
  activeBackend = "cpu";
  console.error("IDENTITY_RUNTIME_CPU_FALLBACK");
}

async function loadFaceApi() {
  if (!loading) {
    const pending = (async () => {
      let dir: string;
      try {
        dir = (await assertIdentityModelAssets()).dir;
      } catch (error) {
        if (error instanceof FaceIdentityModelError) throw error;
        throw new FaceIdentityModelError();
      }

      const faceapi = loadFaceApiRuntime() as FaceApiNamespace;
      try {
        await selectIdentityBackend(faceapi);
        // Detection, alignment, and the 128-d recognition net only.
        // Age, gender, and expression nets are never loaded.
        await faceapi.nets.ssdMobilenetv1.loadFromDisk(dir);
        await faceapi.nets.faceLandmark68Net.loadFromDisk(dir);
        await faceapi.nets.faceRecognitionNet.loadFromDisk(dir);
      } catch (error) {
        if (error instanceof FaceIdentityModelError) throw error;
        throw new FaceIdentityModelError();
      }
      return faceapi;
    })();
    loading = pending;
    pending.catch(() => {
      if (loading === pending) loading = null;
    });
  }
  return loading;
}

/** Start the shared model load. Safe to call more than once. */
export function prepareIdentityRuntime() {
  return loadFaceApi().then(() => undefined);
}

function toDescriptor(value: Float32Array | number[] | undefined) {
  if (!value || value.length !== FACE_DESCRIPTOR_LENGTH) return null;
  const descriptor: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    if (!Number.isFinite(item)) return null;
    descriptor.push(item);
  }
  return descriptor;
}

async function decodeIdentityTensor(faceapi: FaceApiNamespace, jpeg: Buffer) {
  const { data, info } = await sharp(jpeg)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const pixels = new Float32Array(data.length);
  for (let index = 0; index < data.length; index += 1) {
    pixels[index] = data[index];
  }
  return {
    width,
    height,
    tensor: faceapi.tf.tensor3d(pixels, [height, width, 3], "float32"),
  };
}

function detectorOptions(faceapi: FaceApiNamespace) {
  return new faceapi.SsdMobilenetv1Options({
    minConfidence: FACE_DETECTOR_MIN_CONFIDENCE,
    maxResults: 5,
  });
}

/**
 * One SSD pass, then landmark alignment and the existing 128-d recognition
 * net. A second detection pass is not run. Descriptors are returned only
 * when exactly one face is present.
 */
export async function analyzeIdentityImage(jpeg: Buffer): Promise<FaceAnalysis> {
  const faceapi = await loadFaceApi();
  const decoded = await decodeIdentityTensor(faceapi, jpeg);
  try {
    const detailed = await faceapi
      .detectAllFaces(decoded.tensor, detectorOptions(faceapi))
      .withFaceLandmarks()
      .withFaceDescriptors();
    const faces = Array.isArray(detailed) ? detailed : [];
    const face = faces[0] ?? null;
    const box = face?.detection?.box;
    return {
      faceCount: faces.length,
      score: Number(face?.detection?.score ?? 0),
      boxWidth: Number(box?.width ?? 0),
      boxHeight: Number(box?.height ?? 0),
      imageWidth: decoded.width,
      imageHeight: decoded.height,
      descriptor: faces.length === 1 ? toDescriptor(face?.descriptor) : null,
    };
  } finally {
    decoded.tensor.dispose();
  }
}

export type IdentityStageProfile = {
  modelInitMs: number;
  imageDecodeMs: number;
  faceDetectionMs: number;
  landmarkAndDescriptorMs: number;
  totalMs: number;
  faceCount: number;
  descriptorLength: number;
};

/**
 * Stage timings for the benchmark script. Detection is timed on its own,
 * then the production chain (detection + landmarks + descriptor) is timed.
 * landmarkAndDescriptorMs is the chain minus the detection-only pass.
 * The descriptor itself is not returned.
 */
export async function profileIdentityImage(jpeg: Buffer): Promise<IdentityStageProfile> {
  const totalStarted = performance.now();
  const initStarted = performance.now();
  const faceapi = await loadFaceApi();
  const modelInitMs = performance.now() - initStarted;

  const decodeStarted = performance.now();
  const decoded = await decodeIdentityTensor(faceapi, jpeg);
  const imageDecodeMs = performance.now() - decodeStarted;
  const options = detectorOptions(faceapi);

  try {
    const detectionStarted = performance.now();
    const detected = await faceapi.detectAllFaces(decoded.tensor, options);
    const faceDetectionMs = performance.now() - detectionStarted;
    const detectionCount = Array.isArray(detected) ? detected.length : 0;

    const chainStarted = performance.now();
    const detailed = await faceapi
      .detectAllFaces(decoded.tensor, options)
      .withFaceLandmarks()
      .withFaceDescriptors();
    const chainMs = performance.now() - chainStarted;
    const faces = Array.isArray(detailed) ? detailed : [];
    const descriptor =
      faces.length === 1 ? toDescriptor(faces[0]?.descriptor) : null;

    return {
      modelInitMs,
      imageDecodeMs,
      faceDetectionMs,
      landmarkAndDescriptorMs: Math.max(0, chainMs - faceDetectionMs),
      totalMs: performance.now() - totalStarted,
      faceCount: faces.length || detectionCount,
      descriptorLength: descriptor?.length ?? 0,
    };
  } finally {
    decoded.tensor.dispose();
  }
}
