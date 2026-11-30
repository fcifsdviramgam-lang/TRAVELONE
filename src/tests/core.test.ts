import { describe, it, expect, vi } from "vitest";
import crypto from "crypto";
import { hasPermission } from "@/lib/auth";
import { formatINR, buildUberDeepLink } from "@/lib/format";
import { extractTripDraft, estimateAiCostUsd, runDeterministicRouteToolFromPrompt } from "@/lib/ai";
import { encryptSecret, decryptSecret, sha256Hex } from "@/lib/crypto";
import { checkRateLimit } from "@/lib/rate-limit";
import { parseOcrJson, isSupportedImageMime } from "@/lib/ocr";
import { buildGoogleAuthUrl } from "@/lib/google-oauth";
import { generatePackingChecklist } from "@/lib/packing";
import { buildSignedS3Request, s3DeleteObject } from "@/lib/s3";
import { calculateGroupSplit } from "@/lib/split";
import { generateTripDossierDocx } from "@/lib/docx-export";
import { planMultimodalJourneys } from "@/lib/routing/engine";
import { runBookingSaga } from "@/lib/booking/saga";
import { evaluateConnectionDisruption } from "@/lib/disruption/engine";
import { calculatePromoDiscount, verifyWebhookSignature } from "@/lib/payments/gateway";
import { formatMoney, convertFromINR } from "@/lib/currency";
import { interpretWmoCode } from "@/lib/weather";

describe("TravelOne v8 Complete Production Test Suite", () => {
  it("surfaces cloud storage delete failures but accepts already-absent objects", async () => {
    const config = {
      endpoint: "https://r2.example.com",
      region: "auto",
      bucket: "b",
      accessKeyId: "AK",
      secretAccessKey: "SK",
    };
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValueOnce({ ok: false, status: 404 });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(s3DeleteObject(config, "a.pdf")).rejects.toThrow("Cloud S3 delete failed (503)");
      await expect(s3DeleteObject(config, "a.pdf")).resolves.toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("plans realistic door-to-door multimodal journeys with mandatory transfer buffers", () => {
    const results = planMultimodalJourneys({
      origin: "Mehsana, Gujarat",
      destination: "Mumbai Airport (BOM)",
      tripType: "one_way",
      travelDate: "2026-12-05",
      departureTime: "07:00",
      adults: 1,
      children: 0,
      seniors: 0,
      luggage: "medium",
    });

    expect(results.length).toBeGreaterThanOrEqual(4);
    for (const j of results) {
      for (let i = 0; i < j.segments.length - 1; i++) {
        const arriveMs = new Date(j.segments[i].scheduledArriveAt).getTime();
        const nextDepartMs = new Date(j.segments[i + 1].scheduledDepartAt).getTime();
        expect(nextDepartMs).toBeGreaterThanOrEqual(
          arriveMs + j.segments[i].transferBufferMin * 60_000 - 1000
        );
      }
    }
  });

  it("integrates approved Partner DB routes transparently alongside organic results", () => {
    const results = planMultimodalJourneys(
      {
        origin: "Ahmedabad",
        destination: "Udaipur",
        tripType: "one_way",
        travelDate: "2026-12-05",
        departureTime: "08:00",
        adults: 2,
        children: 0,
        seniors: 0,
        luggage: "medium",
      },
      [
        {
          id: "pr-1",
          businessName: "Gujarat Express Travels",
          mode: "private_bus",
          originCity: "Ahmedabad",
          destCity: "Udaipur",
          departureTime: "08:30",
          durationMin: 260,
          fareInr: 600,
          seatsAvailable: 12,
          isAc: true,
          refundable: true,
          isSponsored: false,
        },
      ]
    );
    const partnerOption = results.find((r) => r.id.includes("partner-pr-1"));
    expect(partnerOption?.priceVerificationStatus).toBe("partner_verified");
    expect(partnerOption?.totalFareInr).toBe(1200);
  });

  it("executes Booking Saga with automatic compensating rollback on partial failure", () => {
    const journeys = planMultimodalJourneys({
      origin: "Ahmedabad",
      destination: "Delhi",
      tripType: "one_way",
      travelDate: "2026-12-05",
      departureTime: "07:00",
      adults: 1,
      children: 0,
      seniors: 0,
      luggage: "medium",
    });
    const multiSeg = journeys.find((j) => j.segments.length >= 3)!;

    expect(runBookingSaga(multiSeg.segments).overallStatus).toBe("confirmed");

    const failOrder = multiSeg.segments[multiSeg.segments.length - 1].segmentOrder;
    const failedSaga = runBookingSaga(multiSeg.segments, { simulateFailSegmentOrder: failOrder });
    expect(failedSaga.overallStatus).toBe("partial_failure");
    expect(failedSaga.compensatedCount).toBeGreaterThanOrEqual(1);
  });

  it("detects missed connections on delay and generates replacement alternatives", () => {
    const journeys = planMultimodalJourneys({
      origin: "Mehsana",
      destination: "Mumbai Airport (BOM)",
      tripType: "one_way",
      travelDate: "2026-12-05",
      departureTime: "07:00",
      adults: 1,
      children: 0,
      seniors: 0,
      luggage: "medium",
    });
    const trainJourney = journeys.find((j) => j.modesUsed.includes("train"))!;
    const tracked = trainJourney.segments.map((s) => ({
      id: s.id,
      segmentOrder: s.segmentOrder,
      mode: s.mode,
      providerName: s.providerName,
      fromName: s.fromName,
      toName: s.toName,
      scheduledDepartAt: s.scheduledDepartAt,
      scheduledArriveAt: s.scheduledArriveAt,
      delayMinutes: 0,
      fareInr: s.fareInr,
      cancellationPolicy: s.cancellationPolicy,
    }));

    const risk = evaluateConnectionDisruption({
      segments: tracked,
      delayedSegmentOrder: 1,
      delayMinutes: 90,
      finalDestination: "Mumbai Airport (BOM)",
    });
    expect(risk.riskLevel).toBe("missed_connection");
    expect(risk.alternativeOptions.length).toBeGreaterThan(0);
  });

  it("converts INR to USD/EUR/AED and computes weather travel advisories", () => {
    expect(convertFromINR(8500, "USD")).toBe(100);
    expect(formatMoney(8500, "USD")).toContain("$100");
    expect(formatMoney(8500, "INR")).toContain("8,500");
    expect(interpretWmoCode(45).extraBufferMin).toBe(20);
    expect(interpretWmoCode(61).extraBufferMin).toBe(15);
    expect(interpretWmoCode(95).extraBufferMin).toBe(30);
    expect(interpretWmoCode(0).extraBufferMin).toBe(0);
  });

  it("validates AI routing tool, promo discounts, webhooks, RBAC, 2FA, OCR, S3, Split & DOCX", async () => {
    expect(
      runDeterministicRouteToolFromPrompt("Take me from Mehsana to Mumbai Airport tomorrow under ₹5,000")
        ?.journeys.length
    ).toBeGreaterThan(0);

    expect(
      calculatePromoDiscount({
        subtotalInr: 4000,
        discountType: "percent",
        discountValue: 10,
        maxDiscountInr: 500,
        minOrderInr: 500,
      })
    ).toBe(400);

    const payload = JSON.stringify({ event: "payment.captured" });
    const sig = crypto.createHmac("sha256", "sec").update(payload).digest("hex");
    expect(verifyWebhookSignature(payload, sig, "sec")).toBe(true);

    expect(hasPermission("super_admin", "settings:manage")).toBe(true);
    expect(hasPermission("partner", "partner:manage")).toBe(true);
    expect(decryptSecret(encryptSecret("SECRET"))).toBe("SECRET");
    expect(sha256Hex("otp-test").length).toBe(64);
    expect((await checkRateLimit(`rl-${Date.now()}`, 1, 60_000)).allowed).toBe(true);
    expect(formatINR(125000)).toContain("1,25,000");
    expect(buildUberDeepLink("Airport")).toContain("https://m.uber.com/ul/");
    expect(estimateAiCostUsd("gemini", 1000, 500)).toBeGreaterThan(0);
    expect(extractTripDraft('```trip_draft\n{"title":"T","origin":"A","destination":"B"}\n```')).not.toBeNull();
    expect(parseOcrJson('{"documentType":"Ticket","amountInr":500,"summary":"ok","rawText":"ok"}')?.amountInr).toBe(500);
    expect(isSupportedImageMime("image/png", "x.png")).toBe(true);
    expect(buildGoogleAuthUrl("st")).toContain("state=st");
    expect(generatePackingChecklist("flight", 2).length).toBeGreaterThan(5);
    expect(
      buildSignedS3Request({
        config: {
          endpoint: "https://r2.example.com",
          region: "auto",
          bucket: "b",
          accessKeyId: "AK",
          secretAccessKey: "SK",
        },
        method: "GET",
        key: "a.pdf",
      }).headers.Authorization
    ).toContain("AWS4-HMAC-SHA256");

    const split = calculateGroupSplit([{ name: "A" }, { name: "B" }], [{ paidByName: "A", amountInr: 1000 }]);
    expect(split.settlements[0]?.amountInr).toBe(500);

    const buf = await generateTripDossierDocx({
      orgHeader: "TravelOne",
      orgFooter: "IST",
      trip: {
        recordCode: "TRV-1",
        title: "Test",
        origin: "A",
        destination: "B",
        startDate: new Date(),
        endDate: new Date(),
        mode: "train",
        status: "approved",
        budgetInr: 1000,
        actualSpendInr: 1000,
        ownerName: "A",
      },
      legs: [],
      expenses: [],
      tasks: [],
      split,
    });
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  });
});
