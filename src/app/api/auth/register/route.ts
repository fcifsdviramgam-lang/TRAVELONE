import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSessionForUser, setSessionCookie } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const registerSchema = z.object({
  fullName: z.string().min(2, "Name must be at least 2 characters").max(120),
  email: z.string().email("Invalid email address").toLowerCase(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  department: z.string().max(80).optional(),
});

export async function POST(req: Request) {
  const rl = checkRateLimit(`register:${getClientIp(req)}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many registration attempts. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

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
      const existingAdmin = await tx.user.findFirst({
        where: { role: "super_admin" },
        select: { id: true },
      });
      const created = await tx.user.create({
        data: {
          fullName,
          email,
          passwordHash,
          role: existingAdmin ? "employee" : "super_admin",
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
      // Resolve concurrent first-signup race deterministically (only earliest super_admin keeps role)
      if (created.role === "super_admin") {
        const earliest = await tx.user.findFirst({
          where: { role: "super_admin" },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true },
        });
        if (earliest && earliest.id !== created.id) {
          return tx.user.update({
            where: { id: created.id },
            data: { role: "employee" },
            select: {
              id: true,
              email: true,
              fullName: true,
              role: true,
              department: true,
              preferredLang: true,
            },
          });
        }
      }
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
    console.error("Register error:", err);
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
