import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomTokenHex } from "@/lib/crypto";
import {
  isGoogleOAuthConfigured,
  buildGoogleAuthUrl,
  GOOGLE_OAUTH_STATE_COOKIE,
} from "@/lib/google-oauth";

export async function GET() {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/login?error=google_not_configured", process.env.NEXT_PUBLIC_APP_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000")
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
