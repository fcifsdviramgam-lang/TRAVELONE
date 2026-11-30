import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-travelone-account-path", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/admin/:path*", "/ai/:path*", "/alerts/:path*", "/approvals/:path*", "/autonomous/:path*",
    "/dashboard/:path*", "/documents/:path*", "/expenses/:path*", "/live/:path*", "/partner/:path*",
    "/profile/:path*", "/refunds/:path*", "/reports/:path*", "/support/:path*", "/trips/:path*", "/wallet/:path*",
  ],
};
