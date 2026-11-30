import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { executeAuthorizedBookingSaga } from "@/lib/booking/orchestrator";

const executeSchema = z.object({
  tripRequestId: z.string().uuid(),
  paymentOrderId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(80).optional(),
  simulateFailOrder: z.coerce.number().int().min(1).max(12).optional(),
  simulateTimeoutOrder: z.coerce.number().int().min(1).max(12).optional(),
  simulateRecoveredOnStatusCheck: z.boolean().optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Automatic provider booking is not available yet. Use the provider links to book each leg directly." },
      { status: 503 }
    );
  }

  const parsed = await parseJsonBody(req, executeSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  try {
    const result = await executeAuthorizedBookingSaga({
      userId: user.id,
      tripRequestId: d.tripRequestId,
      paymentOrderId: d.paymentOrderId,
      idempotencyKey: d.idempotencyKey,
      sim: {
        failOrder: d.simulateFailOrder,
        timeoutOrder: d.simulateTimeoutOrder,
        recoveredOnStatusCheck: d.simulateRecoveredOnStatusCheck,
      },
    });

    const b = result.booking;
    return NextResponse.json(
      {
        duplicatePrevented: result.duplicatePrevented,
        booking: {
          ...b,
          subtotalInr: Number(b.subtotalInr),
          taxesAndFeesInr: Number(b.taxesAndFeesInr),
          discountInr: Number(b.discountInr),
          totalPayableInr: Number(b.totalPayableInr),
          segments: b.segments.map((s) => ({ ...s, fareInr: Number(s.fareInr) })),
          payments: b.payments.map((p) => ({
            ...p,
            amountInr: Number(p.amountInr),
            gstAmountInr: Number(p.gstAmountInr),
            refundAmountInr: Number(p.refundAmountInr),
          })),
        },
      },
      { status: result.duplicatePrevented ? 200 : 201 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Booking orchestration failed";
    if (msg.startsWith("UNAUTHORIZED:")) {
      return NextResponse.json({ error: msg.replace("UNAUTHORIZED: ", "") }, { status: 403 });
    }
    if (msg.startsWith("HOLD_EXPIRED:")) {
      return NextResponse.json({ error: msg.replace("HOLD_EXPIRED: ", "") }, { status: 410 });
    }
    if (
      msg.startsWith("PAYMENT_UNVERIFIED:") ||
      msg.startsWith("APPROVAL_MISSING:") ||
      msg.startsWith("QUOTE_INVALID:")
    ) {
      return NextResponse.json({ error: msg.replace(/^[A-Z_]+:\s*/, "") }, { status: 400 });
    }
    console.error("Booking execute error:", err);
    return NextResponse.json({ error: "Booking orchestration failed." }, { status: 500 });
  }
}
