import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getStorageBackendName } from "@/lib/storage";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      database: "connected",
      storage: getStorageBackendName(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Health check failed:", err);
    return NextResponse.json(
      { status: "error", database: "disconnected" },
      { status: 503 }
    );
  }
}
