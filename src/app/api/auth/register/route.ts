import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createSessionForUser, setSessionCookie } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/http";
import { newPasswordSchema } from "@/lib/password-policy";

const registerSchema = z.object({
  fullName: z.string().min(2, "Name must be at least 2 characters").max(120),
  email: z.string().trim().email("Invalid email address").max(254).toLowerCase()
    .refine(email => !email.endsWith("@travelone.local"), "Use a valid email address for registration."),
  password: newPasswordSchema,
  department: z.string().max(80).optional(),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`register:${getClientIp(req)}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many registration attempts. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const parsed = await parseJsonBody(req, registerSchema);
    if (parsed.error) return parsed.error;

    const { fullName, email, password, department } = parsed.data;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          fullName,
          email,
          passwordHash,
          // Public sign-up must never bootstrap an administrator. Seed the first
          // administrator through the controlled deployment setup instead.
          role: "employee",
          department: department?.trim() || "General",
          lastLoginAt: new Date(),
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          department: true,
          preferredLang: true,
        },
      });
      return created;
    });

    const token = await createSessionForUser(user.id, user.role, req.headers.get("user-agent"));
    await setSessionCookie(token);
    await logAudit({
      actorId: user.id,
      action: "REGISTER",
      entityType: "User",
      entityId: user.id,
      summary: `Registered account ${user.email} (${user.role})`,
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
    }
    console.error("Registration failed.");
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
