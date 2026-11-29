import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { getAppSettings } from "@/lib/settings";
import { logAudit } from "@/lib/audit";

const settingsPatchSchema = z.object({
  organization: z
    .object({
      appName: z.string().min(2).max(80),
      organizationName: z.string().min(2).max(120),
      reportHeader: z.string().max(200),
      reportFooter: z.string().max(200),
    })
    .optional(),
  ai_config: z
    .object({
      provider: z.enum(["gemini", "openai"]),
      model: z.string().min(2).max(80),
      monthlyTokenLimitPerUser: z.coerce.number().min(1000).max(50000000).default(250000),
      usdToInrRate: z.coerce.number().min(50).max(200).default(85),
    })
    .optional(),
  enabled_modules: z
    .object({
      trips: z.boolean(),
      expenses: z.boolean(),
      documents: z.boolean(),
      reports: z.boolean(),
      ai: z.boolean(),
    })
    .optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const settings = await getAppSettings();
  return NextResponse.json({ settings });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const parsed = await parseJsonBody(req, settingsPatchSchema);
  if (parsed.error) return parsed.error;

  for (const [key, value] of Object.entries(parsed.data)) {
    if (!value) continue;
    await prisma.appSetting.upsert({
      where: { key },
      update: { value: value as Prisma.InputJsonValue },
      create: { key, value: value as Prisma.InputJsonValue },
    });
  }

  await logAudit({
    actorId: user.id,
    action: "UPDATE",
    entityType: "AppSetting",
    summary: `Updated system settings (${Object.keys(parsed.data).join(", ")})`,
  });

  const settings = await getAppSettings();
  return NextResponse.json({ settings });
}
