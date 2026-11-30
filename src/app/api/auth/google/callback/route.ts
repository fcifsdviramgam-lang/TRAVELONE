import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAppOrigin } from "@/lib/app-origin";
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
  const url = new URL(req.url);
  const baseUrl = getAppOrigin() || url.origin;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  const cookieStore = await cookies();
  const savedState = cookieStore.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  cookieStore.delete(GOOGLE_OAUTH_STATE_COOKIE);

  if (oauthError || !code || !state || !savedState || state !== savedState) {
    return NextResponse.redirect(new URL("/login?error=google_oauth_failed", baseUrl));
  }

  let googleUser;
  try {
    googleUser = await exchangeGoogleCodeForUser(code);
  } catch {
    return NextResponse.redirect(new URL("/login?error=google_oauth_failed", baseUrl));
  }
  if (!googleUser || !googleUser.email_verified) {
    return NextResponse.redirect(new URL("/login?error=google_unverified", baseUrl));
  }

  let user = await prisma.user.findUnique({ where: { googleId: googleUser.sub } });

  if (!user) {
    try {
      // The email on a pre-existing password account has no verified ownership.
      user = await prisma.user.create({
        data: {
          email: googleUser.email,
          googleId: googleUser.sub,
          authProvider: "google",
          fullName: googleUser.name,
          role: "employee",
          department: "General",
        },
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") throw err;
      user = await prisma.user.findUnique({ where: { googleId: googleUser.sub } });
      if (!user) return NextResponse.redirect(new URL("/login?error=google_account_exists", baseUrl));
    }
  }
  if (!user.isActive) {
    return NextResponse.redirect(new URL("/login?error=account_disabled", baseUrl));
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
