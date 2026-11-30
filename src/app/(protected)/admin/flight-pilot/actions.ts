"use server";

import { getAuthSecretRaw, getCurrentUser, hasPermission } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import {
  createDuffelSandbox, isTestToken, validSearch, publicFlight, type TestFlight, type CancellationQuote,
} from "@/lib/providers/duffel-sandbox";
import { approveToken, matchesApproval, flightApprovalFacts, cancellationApprovalFacts } from "@/lib/booking/duffel-approval";

export type PilotState = {
  error?: string;
  offers?: TestFlight[];
  rechecked?: TestFlight;
  approval?: string;
  attemptId?: string;
  status?: string;
  orderId?: string;
  reference?: string;
  cancellation?: CancellationQuote;
};

const amountError = "The approved fare, itinerary or refund terms changed or expired. Recheck before approving again.";
const reconcile = "Provider outcome not verified. Do not submit a new order. Check this attempt against the Duffel test dashboard.";
const read = (data: FormData, key: string) => {
  const v = data.get(key);
  return typeof v === "string" ? v.slice(0, 300) : "";
};

export async function runFlightPilot(_previous: PilotState, data: FormData): Promise<PilotState> {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.role, "settings:manage")) return { error: "Admin permission required." };
  const token = process.env.DUFFEL_TEST_TOKEN;
  if (!isTestToken(token)) return { error: "A server-side Duffel test token is required." };
  const rate = await checkRateLimit(`duffel-pilot:${user.id}`, 20, 60_000);
  if (!rate.allowed) return { error: "Please wait before retrying." };

  const api = createDuffelSandbox(token);
  const step = read(data, "step");
  const offerId = read(data, "offerId");
  const rowId = read(data, "attemptId");
  const proof = read(data, "approval");
  const key = getAuthSecretRaw();
  const db = prisma.sandboxFlightAttempt;

  try {
    if (step === "search") {
      const origin = read(data, "origin").trim().toUpperCase();
      const destination = read(data, "destination").trim().toUpperCase();
      const date = read(data, "date");
      if (!validSearch(origin, destination, date)) return { error: "Enter two different airport codes and a valid date." };
      return { offers: await api.search(origin, destination, date) };
    }
    if (step === "recheck") {
      const fare = await api.recheck(offerId);
      if (!fare.passengerId) return { error: "Duffel did not supply a valid test passenger for this fare." };
      return { rechecked: publicFlight(fare), approval: approveToken(key, user.id, "book", flightApprovalFacts(fare), fare.expiresAt) };
    }
    if (step === "book") {
      if (read(data, "confirm") !== "yes" || !proof) return { error: "Explicit approval of the test fare is required." };
      const prior = await db.findUnique({ where: { offerId } });
      if (prior) {
        if (prior.userId !== user.id) return { error: "A test attempt already exists for this offer." };
        return {
          attemptId: prior.id, status: prior.state, orderId: prior.providerOrderId ?? undefined,
          reference: prior.providerReference ?? undefined,
        };
      }
      const pending = await db.findUnique({ where: { pendingOwner: user.id } });
      if (pending) return { attemptId: pending.id, orderId: pending.providerOrderId ?? undefined, status: pending.state, error: reconcile };
      const fare = await api.recheck(offerId);
      if (!fare.passengerId || !matchesApproval(proof, key, user.id, "book", flightApprovalFacts(fare))) {
        return { error: amountError };
      }
      // Unique offer ID and write-before-send deliberately stop automatic resubmission.
      // A database error here means no provider order is attempted.
      const row = await db.create({ data: {
        offerId: fare.id, userId: user.id, fareAmount: fare.amount, fareCurrency: fare.currency,
        state: "order_pending", approvedAt: new Date(), pendingOwner: user.id, approvedOffer: publicFlight(fare),
      } });
      try {
        const orderId = await api.order(fare, row.id);
        await db.update({ where: { id: row.id }, data: { providerOrderId: orderId } });
        const result = await api.orderStatus(orderId, fare.amount, fare.currency, row.id);
        const state = result.cancelled ? "cancelled" : "verified_test_order";
        const saved = await db.updateMany({ where: { id: row.id, state: "order_pending" },
          data: { state, providerReference: result.reference, pendingOwner: null } });
        if (!saved.count) return { attemptId: row.id, orderId, error: "This test attempt changed. Check its status." };
        return { attemptId: row.id, status: state, orderId, reference: result.reference };
      } catch {
        return { attemptId: row.id, status: "order_pending", error: reconcile };
      }
    }

    if (!/^[0-9a-f-]{36}$/i.test(rowId)) return { error: "A valid test attempt is required." };
    const row = await db.findFirst({ where: { id: rowId, userId: user.id } });
    if (!row) return { error: "Test attempt not found." };
    const view = {
      attemptId: row.id, status: row.state, orderId: row.providerOrderId ?? undefined,
      reference: row.providerReference ?? undefined,
    };

    if (step === "status") {
      const orderId = row.providerOrderId ?? read(data, "providerOrderId");
      if (!orderId) return { ...view, error: reconcile };
      const result = await api.orderStatus(orderId, row.fareAmount, row.fareCurrency, row.id);
      const quoteCanBeRerequested = row.state === "cancel_quote_pending" && Date.now() - row.updatedAt.getTime() > 30_000;
      const state = result.cancelled ? "cancelled" :
        (row.state === "order_pending" || quoteCanBeRerequested) ? "verified_test_order" : row.state;
      const saved = await db.updateMany({ where: { id: row.id, state: row.state }, data: {
        state, providerOrderId: orderId, providerReference: result.reference, pendingOwner: state === "order_pending" ? user.id : null,
      } });
      if (!saved.count) return { ...view, error: "This attempt changed. Check its status again." };
      return { ...view, status: state, orderId, reference: result.reference };
    }
    if (!row.providerOrderId) return { ...view, error: "Verify the test order before requesting cancellation." };
    if (step === "quote_cancellation") {
      if (row.state !== "verified_test_order" && row.state !== "cancel_quote_ready") return { ...view, error: "Check the provider order status before requesting another quote." };
      const claim = await db.updateMany({ where: { id: row.id, state: row.state }, data: { state: "cancel_quote_pending" } });
      if (!claim.count) return { ...view, error: "A cancellation request is already in progress." };
      try {
        const q = await api.startCancellation(row.providerOrderId);
        if (q.confirmed) throw new Error("Unexpected confirmed cancellation.");
        if (q.expiresAt && !(Date.parse(q.expiresAt) > Date.now())) throw new Error("Cancellation quote expired.");
        await db.update({ where: { id: row.id }, data: {
          state: "cancel_quote_ready", cancellationId: q.id, cancellationSnapshot: q,
        } });
        return { ...view, status: "cancel_quote_ready", cancellation: q,
          approval: approveToken(key, user.id, "cancel", cancellationApprovalFacts(q), q.expiresAt) };
      } catch {
        // A provider quote has no financial effect. If its details are unknown, stop for review.
        return { ...view, status: "cancel_quote_pending", error: "Refund quote not verified. Check the Duffel test dashboard; nothing was cancelled by this step." };
      }
    }
    if (step === "confirm_cancel") {
      if (row.state !== "cancel_quote_ready" || !row.cancellationId || read(data, "confirm") !== "yes" || !proof) {
        return { ...view, error: "Provide explicit approval after reviewing the test refund quote." };
      }
      const quote = await api.readCancellation(row.providerOrderId, row.cancellationId);
      if (quote.confirmed || (quote.expiresAt && !(Date.parse(quote.expiresAt) > Date.now())) ||
          !matchesApproval(proof, key, user.id, "cancel", cancellationApprovalFacts(quote))) {
        return { ...view, error: amountError };
      }
      const claim = await db.updateMany({
        where: { id: row.id, state: "cancel_quote_ready", cancellationId: quote.id },
        data: { state: "cancel_pending", cancellationApprovedAt: new Date() },
      });
      if (!claim.count) return { ...view, error: "Cancellation is already in progress. Check status." };
      try {
        await api.confirmCancellation(quote.id);
        const [confirmed, order] = await Promise.all([
          api.readCancellation(row.providerOrderId, quote.id),
          api.orderStatus(row.providerOrderId, row.fareAmount, row.fareCurrency, row.id),
        ]);
        if (!confirmed.confirmed || !order.cancelled) throw new Error("Cancellation not verified.");
        await db.update({ where: { id: row.id }, data: { state: "cancelled", cancellationSnapshot: confirmed } });
        const refundChanged = confirmed.currency !== quote.currency || confirmed.amount !== quote.amount ||
          confirmed.destination !== quote.destination;
        return { ...view, status: "cancelled", cancellation: confirmed, ...(refundChanged
          ? { error: "The test order was cancelled, but Duffel reported a different refund. Review the test dashboard." } : {}) };
      } catch {
        return { ...view, status: "cancel_pending", error: "Cancellation is not verified. Check status instead of sending it again." };
      }
    }
    return { ...view, error: "Choose a valid test action." };
  } catch {
    return { attemptId: rowId || undefined, error: "Could not verify this test action. Check your recent attempts and the Duffel test dashboard before trying again." };
  }
}
