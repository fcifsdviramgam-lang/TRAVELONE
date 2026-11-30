import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { documentReadFilter } from "@/lib/document-access";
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
  const doc = await prisma.document.findFirst({
    where: { id, deletedAt: null, ...documentReadFilter(user) },
    include: { versions: true },
  });
  if (!doc) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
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
    const safeFileName = encodeURIComponent(targetFileName.toWellFormed()).replace(/['()*]/g,
      char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": doc.mimeType || "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${safeFileName}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found on storage" }, { status: 404 });
  }
}
