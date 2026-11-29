import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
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
  const doc = await prisma.document.findUnique({ where: { id } });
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
  await deleteUploadedFile(doc.storageKey);

  await logAudit({
    actorId: user.id,
    action: "DELETE",
    entityType: "Document",
    entityId: id,
    summary: `Deleted document "${doc.title}"`,
  });

  return NextResponse.json({ ok: true });
}
