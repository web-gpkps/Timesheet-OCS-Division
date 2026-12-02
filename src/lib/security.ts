/** Deployment origin comes from operator-controlled environment, never from proxy headers. */
export function applicationOrigin(): string | null {
  const configured = process.env.APP_URL?.trim();
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const raw = configured || (vercelHost ? `https://${vercelHost}` : "");
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/** True when the request was made by this site's own pages, not another origin. */
export function sameOrigin(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const supplied = request.headers.get("origin");
  if (!supplied) return false;
  try {
    const expected = applicationOrigin() ?? new URL(request.url).origin;
    return supplied === expected;
  } catch {
    return false;
  }
}
