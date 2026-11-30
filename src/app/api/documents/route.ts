import { assertModuleEnabled } from "@/lib/module-guard";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import {
  validateUploadFile,
  saveUploadedFile,
  extractDocumentText,
  getMaxUploadBytes,
} from "@/lib/storage";
import { parseMultipartFormData } from "@/lib/http";
import { isSupportedImageMime, runVisionOcr } from "@/lib/ocr";
import { getAppSettings } from "@/lib/settings";
import { logAudit } from "@/lib/audit";
import { documentReadFilter, internalDocumentSharingEnabled } from "@/lib/document-access";

export async function GET(req: Request) {
  const modErr = await assertModuleEnabled("documents");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "documents:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() || "";
  const category = searchParams.get("category")?.trim() || "";

  const documents = await prisma.document.findMany({
    where: {
      deletedAt: null,
      AND: [
        documentReadFilter(user),
        ...(category ? [{ category }] : []),
        ...(q
          ? [
              {
                OR: [
                  { title: { contains: q, mode: "insensitive" as const } },
                  { fileName: { contains: q, mode: "insensitive" as const } },
                  { extractedText: { contains: q, mode: "insensitive" as const } },
                ],
              },
            ]
          : []),
      ],
    },
    include: {
      trip: { select: { id: true, recordCode: true, title: true } },
      owner: { select: { fullName: true } },
      versions: {
        select: { id: true, versionNumber: true, fileName: true, fileSizeBytes: true, createdAt: true, uploadedBy: true },
        orderBy: { versionNumber: "desc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    sharingEnabled: internalDocumentSharingEnabled(),
    documents: documents.map((d) => ({
      id: d.id,
      title: d.title,
      fileName: d.fileName,
      mimeType: d.mimeType,
      fileSizeBytes: d.fileSizeBytes,
      category: d.category,
      accessScope: d.accessScope,
      currentVersion: d.currentVersion,
      ocrStatus: d.ocrStatus,
      ocrMetadata: d.ocrMetadata,
      isImage: isSupportedImageMime(d.mimeType, d.fileName),
      hasRagText: Boolean(d.extractedText && d.extractedText.length > 0),
      trip: d.trip,
      ownerName: d.owner.fullName,
      versions: d.versions,
      createdAt: d.createdAt,
    })),
  });
}

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("documents");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "documents:create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const multipart = await parseMultipartFormData(req, getMaxUploadBytes() + 256 * 1024);
    if (multipart.error) return multipart.error;
    const formData = multipart.data;
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please attach a file" }, { status: 400 });
    }

    const title = String(formData.get("title") || file.name).trim().slice(0, 180);
    const category = String(formData.get("category") || "Ticket / Boarding Pass").trim();
    const accessScopeRaw = String(formData.get("accessScope") || "private");
    if (accessScopeRaw !== "private" && !internalDocumentSharingEnabled()) {
      return NextResponse.json({ error: "Document sharing is unavailable on this service." }, { status: 422 });
    }
    const accessScope = ["private", "department", "organization"].includes(accessScopeRaw)
      ? accessScopeRaw
      : "private";
    const tripId = String(formData.get("tripId") || "").trim() || null;
    const notesText = String(formData.get("notesText") || "").trim();
    const autoOcr = String(formData.get("autoOcr") || "true") !== "false";

    if (tripId) {
      const ownedTrip = await prisma.trip.findFirst({
        where: {
          id: tripId,
          deletedAt: null,
          ...(isElevatedRole(user.role) ? {} : { ownerId: user.id }),
        },
        select: { id: true },
      });
      if (!ownedTrip) {
        return NextResponse.json(
          { error: "Selected trip was not found or you do not have access to attach files to it." },
          { status: 403 }
        );
      }
    }

    const validationError = validateUploadFile(file.name, file.type, file.size);
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const storageKey = await saveUploadedFile(file.name, buffer);

    let extractedTextParts: string[] = notesText ? [notesText] : [];
    let ocrStatus = notesText ? "manual" : "none";
    let ocrMetadata: Record<string, unknown> | null = null;

    if (isSupportedImageMime(file.type, file.name) && autoOcr) {
      const settings = await getAppSettings();
      const ocrRes = await runVisionOcr({
        buffer,
        mimeType: file.type,
        providerOverride: settings.ai_config.provider,
        modelOverride: settings.ai_config.model,
      });

      if (ocrRes.data) {
        ocrStatus = "vision_ocr";
        ocrMetadata = { ...ocrRes.data };
        extractedTextParts.push(
          `[AI Vision OCR: ${ocrRes.data.documentType}] ${ocrRes.data.summary}\n${ocrRes.data.rawText}`
        );
        if (ocrRes.promptTokens + ocrRes.completionTokens > 0) {
          await prisma.aiUsageLog.create({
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
          });
        }
      }
    } else {
      const extracted = await extractDocumentText(file.name, file.type, buffer);
      if (extracted.text) {
        extractedTextParts.push(extracted.text);
        ocrStatus = "indexed";
      }
    }

    const combinedText =
      extractedTextParts.filter(Boolean).join("\n").slice(0, 25000) || null;

    const doc = await prisma.document.create({
      data: {
        title,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        fileSizeBytes: file.size,
        storageKey,
        category,
        accessScope,
        currentVersion: 1,
        ocrStatus,
        extractedText: combinedText,
        ocrMetadata: (ocrMetadata ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        tripId,
        ownerId: user.id,
        department: user.department,
        versions: {
          create: {
            versionNumber: 1,
            fileName: file.name,
            storageKey,
            fileSizeBytes: file.size,
            uploadedBy: user.fullName,
          },
        },
      },
    });

    await logAudit({
      actorId: user.id,
      action: "CREATE",
      entityType: "Document",
      entityId: doc.id,
      summary: `Uploaded "${doc.title}" v1 (${doc.fileName}, extract=${ocrStatus})`,
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (err) {
    console.error("Upload document error:", err);
    if (err instanceof Error && err.message.startsWith("Durable document storage is not configured")) {
      return NextResponse.json(
        { error: "Document uploads are unavailable until durable storage is configured. Your file was not saved." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Failed to upload document" }, { status: 500 });
  }
}
