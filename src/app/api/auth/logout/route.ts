import { NextResponse } from "next/server";
import { revokeCurrentSessionCookie } from "@/lib/auth";

export async function POST() {
  await revokeCurrentSessionCookie();
  return NextResponse.json({ ok: true });
}
