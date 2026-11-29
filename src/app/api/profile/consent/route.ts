import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { parseUserConsent } from "@/lib/notifications/dispatch";
import { logAudit } from "@/lib/audit";

const consentSchema = z.object({
  emailConfirmations: z.boolean(),
  smsAlerts: z.boolean(),
  whatsappAlerts: z.boolean(),
  aiPreferenceMemory: z.boolean(),
  dataRetentionDays: z.coerce.number().int().min(30).max(3650),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { consentJson: true },
  });
  return NextResponse.json({ consent: parseUserConsent(dbUser?.consentJson) });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, consentSchema);
  if (parsed.error) return parsed.error;

  await prisma.user.update({
    where: { id: user.id },
    data: { consentJson: parsed.data as unknown as Prisma.InputJsonValue },
  });

  await logAudit({
    actorId: user.id,
    action: "CONSENT_UPDATE",
    entityType: "User",
    entityId: user.id,
    summary: `Updated privacy & notification consents (email=${parsed.data.emailConfirmations}, sms=${parsed.data.smsAlerts}, wa=${parsed.data.whatsappAlerts}, retention=${parsed.data.dataRetentionDays}d)`,
  });

  return NextResponse.json({ consent: parsed.data });
}
