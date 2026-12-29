/**
 * Canonical public origin for links shown to users (certificate verify URLs).
 * Prefers AUTH_URL / NEXTAUTH_URL, then the incoming request host.
 */
export async function getPublicAppOrigin(): Promise<string> {
  const configured = (
    process.env.AUTH_URL ||
    process.env.NEXTAUTH_URL ||
    ""
  )
    .trim()
    .replace(/\/$/, "");
  if (configured) return configured;

  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    const host = h.get("x-forwarded-host") || h.get("host");
    if (!host) return "";
    const forwarded = h.get("x-forwarded-proto");
    const proto =
      forwarded ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1")
        ? "http"
        : "https");
    return `${proto}://${host}`;
  } catch {
    return "";
  }
}

export function certificateVerifyPath(serial: string) {
  return `/verify/${encodeURIComponent(serial)}`;
}

export async function certificateVerifyUrl(serial: string): Promise<string> {
  const path = certificateVerifyPath(serial);
  const origin = await getPublicAppOrigin();
  return origin ? `${origin}${path}` : path;
}
