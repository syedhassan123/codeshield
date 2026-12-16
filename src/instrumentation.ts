/**
 * Next compiles this file for the Edge runtime as well as Node.
 * Node-only identity code is loaded only from the nodejs branch.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerNodeInstrumentation } = await import("./instrumentation-node");
    registerNodeInstrumentation();
  }
}
