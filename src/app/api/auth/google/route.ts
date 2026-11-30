import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomTokenHex } from "@/lib/crypto";
import { getAppOrigin } from "@/lib/app-origin";
import {
  isGoogleOAuthConfigured,
  buildGoogleAuthUrl,
  GOOGLE_OAUTH_STATE_COOKIE,
} from "@/lib/google-oauth";

export async function GET(req: Request) {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/login?error=google_not_configured", getAppOrigin() || req.url)
    );
  }

  const state = randomTokenHex(24);
  const cookieStore = await cookies();
  cookieStore.set(GOOGLE_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10, // 10 minutes
  });

  return NextResponse.redirect(buildGoogleAuthUrl(state));
}
