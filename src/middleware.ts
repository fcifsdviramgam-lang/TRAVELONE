import { NextResponse, type NextRequest } from "next/server";
import { getAppOrigin } from "@/lib/app-origin";

export function middleware(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) {
      const origin = request.headers.get("origin");
      const targetHost = request.headers.get("host");
      const requestOrigin = targetHost ? `${request.nextUrl.protocol}//${targetHost}` : request.nextUrl.origin;
      const sameOrigin = !origin || origin === requestOrigin || origin === getAppOrigin();
      if (!sameOrigin || request.headers.get("sec-fetch-site") === "cross-site") {
        return NextResponse.json({ error: "Cross-origin changes are not permitted." }, { status: 403 });
      }
    }
    return NextResponse.next();
  }
  const headers = new Headers(request.headers);
  headers.set("x-travelone-account-path", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/api/:path*",
    "/admin/:path*", "/ai/:path*", "/alerts/:path*", "/approvals/:path*", "/autonomous/:path*",
    "/dashboard/:path*", "/documents/:path*", "/expenses/:path*", "/live/:path*", "/partner/:path*",
    "/profile/:path*", "/refunds/:path*", "/reports/:path*", "/support/:path*", "/trips/:path*", "/wallet/:path*",
  ],
};
