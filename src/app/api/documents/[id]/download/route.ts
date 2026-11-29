import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import { readUploadedFile } from "@/lib/storage";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("documents");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "documents:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const doc = await prisma.document.findUnique({
    where: { id },
    include: { versions: true },
  });
  if (!doc || doc.deletedAt) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const allowed =
    isElevatedRole(user.role) ||
    doc.ownerId === user.id ||
    doc.accessScope === "organization" ||
    (doc.accessScope === "department" && doc.department === user.department);

  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const versionParam = new URL(req.url).searchParams.get("version");
  let targetKey = doc.storageKey;
  let targetFileName = doc.fileName;

  if (versionParam) {
    const verNum = Number(versionParam);
    const matchedVer = doc.versions.find((v) => v.versionNumber === verNum);
    if (!matchedVer) {
      return NextResponse.json({ error: `Version v${versionParam} not found.` }, { status: 404 });
    }
    targetKey = matchedVer.storageKey;
    targetFileName = matchedVer.fileName;
  }

  try {
    const buf = await readUploadedFile(targetKey);
    const safeFileName = targetFileName.replace(/["\r\n]/g, "");
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": doc.mimeType || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeFileName}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found on storage" }, { status: 404 });
  }
}
