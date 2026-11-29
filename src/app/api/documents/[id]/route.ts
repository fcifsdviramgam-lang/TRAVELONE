import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import { deleteUploadedFile } from "@/lib/storage";
import { logAudit } from "@/lib/audit";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("documents");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "documents:delete")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const doc = await prisma.document.findUnique({
    where: { id },
    include: { versions: { select: { storageKey: true } } },
  });
  if (!doc || doc.deletedAt) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && doc.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await prisma.document.update({
    where: { id },
    data: { deletedAt: new Date() },
  });

  // Clean up ALL historical version blobs alongside latest storageKey (prevents S3/disk leaks)
  const keysToDelete = Array.from(
    new Set([doc.storageKey, ...doc.versions.map((v) => v.storageKey)].filter(Boolean))
  );
  await Promise.all(keysToDelete.map((key) => deleteUploadedFile(key)));

  await logAudit({
    actorId: user.id,
    action: "DELETE",
    entityType: "Document",
    entityId: id,
    summary: `Deleted document "${doc.title}" (${keysToDelete.length} stored version(s) purged)`,
  });

  return NextResponse.json({ ok: true, purgedFiles: keysToDelete.length });
}
