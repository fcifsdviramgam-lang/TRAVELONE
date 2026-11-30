export function getAppOrigin(): string | null {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim();
  if (!configured) return process.env.NODE_ENV !== "production" ? "http://localhost:3000" : null;
  try {
    const url = new URL(configured);
    if (url.username || url.password) return null;
    if (url.protocol === "https:" || (process.env.NODE_ENV !== "production" && url.protocol === "http:")) {
      return url.origin;
    }
  } catch {
    return null;
  }
  return null;
}
