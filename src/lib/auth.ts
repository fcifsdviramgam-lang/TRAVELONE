import { SignJWT, jwtVerify } from "jose";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/crypto";

export const SESSION_COOKIE = "travel_one_session";
export const PENDING_2FA_COOKIE = "travel_one_2fa_pending";

export type UserRole =
  | "super_admin"
  | "administrator"
  | "manager"
  | "partner"
  | "employee"
  | "viewer";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  department: string;
  preferredLang: string;
  twoFactorEnabled: boolean;
  sessionId?: string;
}

const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  super_admin: ["*"],
  administrator: [
    "trips:*",
    "expenses:*",
    "documents:*",
    "reports:*",
    "ai:*",
    "partner:*",
    "users:view",
    "users:manage",
    "settings:view",
    "settings:manage",
    "audit:view",
  ],
  manager: [
    "trips:view",
    "trips:create",
    "trips:edit",
    "trips:delete",
    "trips:approve",
    "expenses:view",
    "expenses:create",
    "expenses:approve",
    "expenses:delete",
    "documents:view",
    "documents:create",
    "documents:delete",
    "reports:view",
    "reports:export",
    "ai:use",
  ],
  partner: [
    "partner:manage",
    "trips:view",
    "trips:create",
    "expenses:view",
    "documents:view",
    "ai:use",
  ],
  employee: [
    "trips:view",
    "trips:create",
    "trips:edit",
    "trips:delete",
    "expenses:view",
    "expenses:create",
    "expenses:delete",
    "documents:view",
    "documents:create",
    "documents:delete",
    "reports:view",
    "reports:export",
    "ai:use",
  ],
  viewer: ["trips:view", "expenses:view", "documents:view", "reports:view"],
};

export function getAuthSecretRaw(): string {
  const secret = process.env.AUTH_SECRET?.trim() || "";
  if (process.env.NODE_ENV === "production" && secret.length < 32) {
    throw new Error(
      "SECURITY FATAL: AUTH_SECRET must be set to at least 32 characters in production."
    );
  }
  return secret || "dev-only-local-auth-secret-never-used-in-production";
}

function getSecretKey(): Uint8Array {
  return new TextEncoder().encode(getAuthSecretRaw());
}

export async function createSessionForUser(
  userId: string,
  role: string,
  userAgent?: string | null,
  sessionId?: string,
): Promise<string> {
  const token = await new SignJWT({ sub: userId, role })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecretKey());

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await prisma.userSession.create({
    data: {
      ...(sessionId ? { id: sessionId } : {}),
      userId,
      tokenHash: sha256Hex(token),
      userAgent: (userAgent || "Web Browser").slice(0, 240),
      expiresAt,
    },
  });

  return token;
}

export async function createTwoFactorChallengeToken(userId: string): Promise<string> {
  return new SignJWT({ sub: userId, purpose: "2fa_challenge" })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(getSecretKey());
}

export async function verifyTwoFactorChallengeToken(token: string): Promise<{ userId: string; id: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (payload.purpose !== "2fa_challenge" || typeof payload.sub !== "string" || typeof payload.jti !== "string") {
      return null;
    }
    return { userId: payload.sub, id: payload.jti };
  } catch {
    return null;
  }
}

export async function setPendingTwoFactorCookie(challengeToken: string) {
  const cookieStore = await cookies();
  cookieStore.set(PENDING_2FA_COOKIE, challengeToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 5,
  });
}

export async function getPendingTwoFactorCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(PENDING_2FA_COOKIE)?.value || null;
}

export async function clearPendingTwoFactorCookie() {
  (await cookies()).delete(PENDING_2FA_COOKIE);
}

export async function setSessionCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function revokeCurrentSessionCookie() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.userSession
      .updateMany({
        where: { tokenHash: sha256Hex(token), revokedAt: null },
        data: { revokedAt: new Date() },
      })
      .catch(() => {});
  }
  cookieStore.delete(SESSION_COOKIE);
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE)?.value;
    if (!token) return null;

    const { payload } = await jwtVerify(token, getSecretKey());
    if (!payload.sub) return null;

    const session = await prisma.userSession.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            department: true,
            preferredLang: true,
            twoFactorEnabled: true,
            isActive: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt < new Date() ||
      !session.user ||
      !session.user.isActive
    ) {
      return null;
    }

    return {
      id: session.user.id,
      email: session.user.email,
      fullName: session.user.fullName,
      role: session.user.role as UserRole,
      department: session.user.department,
      preferredLang: session.user.preferredLang,
      twoFactorEnabled: session.user.twoFactorEnabled,
      sessionId: session.id,
    };
  } catch {
    return null;
  }
}

export function hasPermission(role: UserRole, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[role] || [];
  if (perms.includes("*")) return true;
  if (perms.includes(permission)) return true;
  const [resource] = permission.split(":");
  return perms.includes(`${resource}:*`);
}

export function isElevatedRole(role: UserRole): boolean {
  return role === "super_admin" || role === "administrator" || role === "manager";
}

export function canAssignRole(actorRole: UserRole, targetRole: UserRole): boolean {
  if (actorRole === "super_admin") return true;
  if (actorRole === "administrator") {
    return targetRole !== "super_admin";
  }
  return false;
}
