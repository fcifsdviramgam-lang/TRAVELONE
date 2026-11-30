import { z } from "zod";
import { getAppOrigin } from "@/lib/app-origin";

export const GOOGLE_OAUTH_STATE_COOKIE = "travel_one_google_state";

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim() && getAppOrigin());
}

export function getGoogleRedirectUri(): string {
  const baseUrl = getAppOrigin();
  if (!baseUrl) throw new Error("Google OAuth redirect origin is unavailable.");
  return `${baseUrl}/api/auth/google/callback`;
}

export function buildGoogleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || "",
    redirect_uri: getGoogleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export interface GoogleUserProfile {
  sub: string;
  email: string;
  email_verified: boolean;
  name: string;
}

export async function exchangeGoogleCodeForUser(
  code: string
): Promise<GoogleUserProfile | null> {
  if (!isGoogleOAuthConfigured()) return null;
  const signal = AbortSignal.timeout(8000);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID?.trim() || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET?.trim() || "",
      redirect_uri: getGoogleRedirectUri(),
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) return null;
  const token = z.object({ access_token: z.string().min(1) }).safeParse(await tokenRes.json());
  if (!token.success) return null;

  const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token.data.access_token}` },
    signal,
  });
  if (!userRes.ok) return null;

  const parsed = z.object({
    sub: z.string().min(1).max(255),
    email: z.email().max(254).toLowerCase(),
    email_verified: z.boolean(),
    name: z.string().trim().max(120).optional(),
  }).safeParse(await userRes.json());
  if (!parsed.success) return null;
  const profile = parsed.data;

  return {
    ...profile,
    name: profile.name || "Traveler",
  };
}
