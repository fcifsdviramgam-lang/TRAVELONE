import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import { readUploadedFile } from "@/lib/storage";
import { isSupportedImageMime, runVisionOcr } from "@/lib/ocr";
import { getAppSettings } from "@/lib/settings";
import { logAudit } from "@/lib/audit";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("documents");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "documents:create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc || doc.deletedAt) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && doc.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isSupportedImageMime(doc.mimeType, doc.fileName)) {
    return NextResponse.json(
      { error: "AI Vision OCR supports PNG, JPG, and WEBP images." },
      { status: 400 }
    );
  }

  const buffer = await readUploadedFile(doc.storageKey);
  const settings = await getAppSettings();
  const ocrRes = await runVisionOcr({
    buffer,
    mimeType: doc.mimeType,
    providerOverride: settings.ai_config.provider,
    modelOverride: settings.ai_config.model,
  });

  if (!ocrRes.data) {
    return NextResponse.json(
      { error: ocrRes.error || "Could not extract text from image." },
      { status: 422 }
    );
  }

  const updatedText = [
    `[AI Vision OCR: ${ocrRes.data.documentType}] ${ocrRes.data.summary}`,
    ocrRes.data.rawText,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 25000);

  await prisma.$transaction([
    prisma.document.update({
      where: { id },
      data: {
        ocrStatus: "vision_ocr",
        extractedText: updatedText,
        ocrMetadata: ocrRes.data as unknown as Prisma.InputJsonValue,
      },
    }),
    prisma.aiUsageLog.create({
      data: {
        userId: user.id,
        provider: ocrRes.provider,
        model: ocrRes.model,
        promptTokens: ocrRes.promptTokens,
        completionTokens: ocrRes.completionTokens,
        estimatedCostUsd: ocrRes.estimatedCostUsd,
        estimatedCostInr:
          ocrRes.estimatedCostUsd * (settings.ai_config.usdToInrRate || 85),
      },
    }),
  ]);

  await logAudit({
    actorId: user.id,
    action: "OCR_SCAN",
    entityType: "Document",
    entityId: id,
    summary: `Ran AI Vision OCR on "${doc.title}" (${ocrRes.provider}:${ocrRes.model})`,
  });

  return NextResponse.json({ ocr: ocrRes.data });
}
