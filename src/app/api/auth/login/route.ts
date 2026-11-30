import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  createSessionForUser,
  createTwoFactorChallengeToken,
  setSessionCookie,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/http";

const loginSchema = z.object({
  email: z.string().email().toLowerCase(),
  password: z.string().min(1).max(128),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`login:${getClientIp(req)}`, 15, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many sign-in attempts. Please wait ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const parsed = await parseJsonBody(req, loginSchema);
    if (parsed.error) return NextResponse.json({ error: "Invalid email or password" }, { status: parsed.error.status });

    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });

    if (!user || !user.isActive) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    if (!user.passwordHash) {
      return NextResponse.json(
        { error: "This account uses Google Sign-In. Please click Continue with Google." },
        { status: 401 }
      );
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    if (user.twoFactorEnabled && user.twoFactorSecretEnc) {
      const challengeToken = await createTwoFactorChallengeToken(user.id);
      return NextResponse.json({
        requiresTwoFactor: true,
        challengeToken,
      });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const token = await createSessionForUser(user.id, user.role, req.headers.get("user-agent"));
    await setSessionCookie(token);
    await logAudit({
      actorId: user.id,
      action: "LOGIN",
      entityType: "User",
      entityId: user.id,
      summary: `Signed in as ${user.email}`,
    });

    return NextResponse.json({
      requiresTwoFactor: false,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        department: user.department,
        preferredLang: user.preferredLang,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}
