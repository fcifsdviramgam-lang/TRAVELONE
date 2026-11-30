import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeNaturalLanguageTripRequest, analyzeTripRequestHybrid } from "@/lib/ai/requirement-analyzer";
import { newPasswordSchema } from "@/lib/password-policy";
import { sendPasswordResetEmail } from "@/lib/email";
import { exchangeGoogleCodeForUser } from "@/lib/google-oauth";
import { resolveAvailabilityIndicator } from "@/lib/providers/registry";
import { fetchDestinationWeather } from "@/lib/weather";
import { authenticator } from "otplib";
import { verifyAuthenticatorCode } from "@/lib/totp";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("production safety and AI reliability", () => {
  it("allows an authenticator code immediately after the clock rolls over", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:01:00Z"));
    const secret = authenticator.generateSecret();
    const previous = authenticator.clone({ epoch: Date.now() - 1000 }).generate(secret);
    const expired = authenticator.clone({ epoch: Date.now() - 31_000 }).generate(secret);
    expect(verifyAuthenticatorCode(previous, secret)).toBe(true);
    expect(verifyAuthenticatorCode(expired, secret)).toBe(false);
  });

  it("reads Indian dates and carries explicit passenger constraints through revisions", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T20:00:00Z"));
    const first = analyzeNaturalLanguageTripRequest(
      "From Ahmedabad to Mumbai tomorrow morning, two adults, one child, and one senior under ₹3000"
    );
    expect(first).toMatchObject({
      departureDate: "2026-12-03", adults: 2, children: 1, seniors: 1,
      pickupAddress: "Ahmedabad", destinationAddress: "Mumbai", maxBudgetInr: 3000,
    });
    const second = analyzeNaturalLanguageTripRequest("Leave at 6:30 PM and no flights", first);
    expect(second).toMatchObject({
      departureTime: "18:30", avoidModes: ["flight"],
      pickupAddress: "Ahmedabad", destinationAddress: "Mumbai", maxBudgetInr: 3000,
    });
    const third = analyzeNaturalLanguageTripRequest("Budget of 4000", second);
    expect(third).toMatchObject({ maxBudgetInr: 4000, departureTime: "18:30", children: 1, avoidModes: ["flight"] });
  });

  it("asks for a valid date instead of throwing for an impossible round-trip date", () => {
    const result = analyzeNaturalLanguageTripRequest("From Ahmedabad to Mumbai on 2027-02-30, round trip");
    expect(result.missingEssentialFields).toContain("departureDate");
    expect(result.returnDate).toBeNull();
  });

  it("keeps ungrounded model locations out and falls back during provider failure", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-only");
    const prompt = "અમદાવાદ જવું છે";
    const base = analyzeNaturalLanguageTripRequest(prompt);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ candidates: [{ content: { parts: [{ text: '{"pickupAddress":"Invented City"}' }] } }] }))
      .mockRejectedValueOnce(new Error("Provider unavailable"));
    vi.stubGlobal("fetch", fetcher);
    expect(await analyzeTripRequestHybrid(prompt, true)).toEqual(base);
    expect(await analyzeTripRequestHybrid(prompt, true)).toEqual(base);
    expect(await analyzeTripRequestHybrid(prompt)).toEqual(base);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[0][0])).not.toContain("test-only");
  });

  it("enforces bcrypt's UTF-8 size limit for new passwords", () => {
    expect(newPasswordSchema.safeParse("🟢".repeat(18)).success).toBe(true);
    expect(newPasswordSchema.safeParse("🟢".repeat(19)).success).toBe(false);
  });

  it("never logs the reset link when email delivery fails", async () => {
    vi.stubEnv("RESEND_API_KEY", "fixture");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 429 })));
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sendPasswordResetEmail({
      to: "fixture@example.test", resetUrl: "https://example.test/reset-password?token=fixture-only",
    })).toBe(false);
    expect(info).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("Password reset email delivery rejected", { status: 429 });
  });

  it("requires a real boolean for Google email verification", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "fixture");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "fixture");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.test");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: "fixture" }))
      .mockResolvedValueOnce(Response.json({ sub: "identity", email: "fixture@example.test", email_verified: "false" })));
    expect(await exchangeGoogleCodeForUser("fixture")).toBeNull();
  });

  it("labels partner listings and modeled fares without claiming live seats", () => {
    expect(resolveAvailabilityIndicator({ dataSource: "partner_db" })).toMatchObject({
      isLiveVerified: false, indicator: "scheduled_listing",
    });
    expect(resolveAvailabilityIndicator({ dataSource: "demo_adapter" }).indicator).toBe("estimated_fare");
  });

  it("does not turn an incomplete response into fair weather", async () => {
    vi.stubEnv("TRAVELONE_WEATHER_DISABLED", "false");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ current: {} })));
    expect(await fetchDestinationWeather("Ahmedabad", 23, 72)).toMatchObject({ source: "unavailable" });
  });

  it("keeps the non-commercial weather feed out of production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TRAVELONE_WEATHER_DISABLED", "false");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await fetchDestinationWeather("Ahmedabad", 23, 72)).toMatchObject({ source: "unavailable" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
