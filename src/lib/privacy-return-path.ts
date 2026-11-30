const protectedRoots = new Set([
  "admin", "ai", "alerts", "approvals", "autonomous", "dashboard", "documents", "expenses",
  "live", "partner", "profile", "refunds", "reports", "support", "trips", "wallet",
]);

export function safeAccountReturnPath(raw: string | null): string {
  if (!raw || !/^\/[A-Za-z0-9-]/.test(raw) || /[\\\u0000-\u0020\u007f]/.test(raw)) return "/dashboard";
  const base = "https://travelone.invalid";
  try {
    const url = new URL(raw, base);
    const root = url.pathname.split("/")[1];
    if (url.origin !== base || !protectedRoots.has(root) || /%2f|%5c/i.test(url.pathname)) return "/dashboard";
    return url.pathname + url.search;
  } catch {
    return "/dashboard";
  }
}
