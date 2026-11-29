import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import {
  createSessionForUser,
  createTwoFactorChallengeToken,
  setPendingTwoFactorCookie,
  setSessionCookie,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import {
  exchangeGoogleCodeForUser,
  GOOGLE_OAUTH_STATE_COOKIE,
} from "@/lib/google-oauth";

export async function GET(req: Request) {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000";
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  const cookieStore = await cookies();
  const savedState = cookieStore.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  cookieStore.delete(GOOGLE_OAUTH_STATE_COOKIE);

  if (oauthError || !code || !state || !savedState || state !== savedState) {
    return NextResponse.redirect(new URL("/login?error=google_oauth_failed", baseUrl));
  }

  const googleUser = await exchangeGoogleCodeForUser(code);
  if (!googleUser || !googleUser.email_verified) {
    return NextResponse.redirect(new URL("/login?error=google_unverified", baseUrl));
  }

  let user = await prisma.user.findFirst({
    where: {
      OR: [{ googleId: googleUser.sub }, { email: googleUser.email }],
    },
  });

  if (user) {
    if (!user.isActive) {
      return NextResponse.redirect(new URL("/login?error=account_disabled", baseUrl));
    }
    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        googleId: googleUser.sub,
        authProvider: user.passwordHash ? "hybrid" : "google",
      },
    });
  } else {
    const userCount = await prisma.user.count();
    user = await prisma.user.create({
      data: {
        email: googleUser.email,
        googleId: googleUser.sub,
        authProvider: "google",
        fullName: googleUser.name,
        role: userCount === 0 ? "super_admin" : "employee",
        department: "General",
      },
    });
  }

  // High #4 Fix: Enforce TOTP 2FA even when signing in via Google OAuth
  if (user.twoFactorEnabled && user.twoFactorSecretEnc) {
    const challengeToken = await createTwoFactorChallengeToken(user.id);
    await setPendingTwoFactorCookie(challengeToken);
    return NextResponse.redirect(new URL("/login?twoFactor=1", baseUrl));
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const token = await createSessionForUser(user.id, user.role, req.headers.get("user-agent"));
  await setSessionCookie(token);
  await logAudit({
    actorId: user.id,
    action: "LOGIN_GOOGLE",
    entityType: "User",
    entityId: user.id,
    summary: `Signed in via Google OAuth (${user.email})`,
  });

  return NextResponse.redirect(new URL("/dashboard", baseUrl));
}
