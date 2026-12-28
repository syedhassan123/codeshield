import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Identity weights are read from process.cwd()/assets/face-identity.
  // A traced deploy (Vercel or standalone) does not see that dynamic path,
  // so the manifests and binaries are included for every server entry.
  outputFileTracingIncludes: {
    "*": [
      "./assets/face-identity/**/*",
      "./node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm",
      "./src/lib/identity/tfjs-cpu-shim.cjs",
    ],
    "/*": [
      "./assets/face-identity/**/*",
      "./node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm",
      "./src/lib/identity/tfjs-cpu-shim.cjs",
    ],
    "/**/*": [
      "./assets/face-identity/**/*",
      "./node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm",
      "./src/lib/identity/tfjs-cpu-shim.cjs",
    ],
  },
  serverExternalPackages: [
    "@vladmandic/face-api",
    "@tensorflow/tfjs",
    "@tensorflow/tfjs-backend-cpu",
    "@tensorflow/tfjs-backend-wasm",
    "sharp",
  ],
  experimental: {
    serverActions: {
      // Exam webcam recordings can be large (Phase 7).
      bodySizeLimit: "100mb",
    },
    // Server Actions POST to the page URL (e.g. /student/exam/session/[id]).
    // Next clones that POST for middleware with a 10MB default; raise to match
    // the Server Action limit so exam recordings are not truncated before upload.
    middlewareClientMaxBodySize: "100mb",
  },
};

export default nextConfig;
