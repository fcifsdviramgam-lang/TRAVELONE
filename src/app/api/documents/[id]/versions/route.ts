import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import {
  validateUploadFile,
  saveUploadedFile,
  extractDocumentText,
  getMaxUploadBytes,
} from "@/lib/storage";
import { parseMultipartFormData } from "@/lib/http";
import { logAudit } from "@/lib/audit";

export async function POST(
  req: Request,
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
  const existing = await prisma.document.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && existing.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const multipart = await parseMultipartFormData(req, getMaxUploadBytes() + 256 * 1024);
  if (multipart.error) return multipart.error;
  const formData = multipart.data;
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Please attach a replacement file" }, { status: 400 });
  }

  const validationError = validateUploadFile(file.name, file.type, file.size);
  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const storageKey = await saveUploadedFile(file.name, buffer, file.type || "application/octet-stream");
  const extracted = await extractDocumentText(file.name, file.type, buffer);
  const nextVersion = existing.currentVersion + 1;

  const updated = await prisma.document.update({
    where: { id },
    data: {
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      fileSizeBytes: file.size,
      storageKey,
      currentVersion: nextVersion,
      ocrStatus: extracted.text ? "indexed" : existing.ocrStatus,
      extractedText: extracted.text ?? existing.extractedText,
      versions: {
        create: {
          versionNumber: nextVersion,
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
    action: "UPDATE",
    entityType: "Document",
    entityId: id,
    summary: `Uploaded v${nextVersion} of "${existing.title}" (${file.name})`,
  });

  return NextResponse.json({ document: updated }, { status: 201 });
}
