import { prepareIdentityRuntime } from "@/lib/identity/engine";

/**
 * Start the shared face-identity load after the Node server boots.
 * The model promise is not awaited, so unrelated pages are not blocked.
 * Later identity requests reuse that same cached promise.
 */
export function registerNodeInstrumentation() {
  void prepareIdentityRuntime("warmup").catch(() => {
    console.error("FACE_IDENTITY_MODELS_UNAVAILABLE");
  });
}
