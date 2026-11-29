import { describe, it, expect } from "vitest";
import { buildSafeLlmToolSpecs } from "@/lib/ai/function-caller";
import { parseUserConsent, DEFAULT_USER_CONSENT } from "@/lib/notifications/dispatch";

describe("TravelOne v17 Function Calling & DPDP Consent Suite", () => {
  it("exports strict read-only LLM tool schemas and excludes payment/booking mutations", () => {
    const specs = buildSafeLlmToolSpecs();
    const names = specs.map((s) => s.function.name);
    expect(names).toContain("analyzeTravelRequirements");
    expect(names).toContain("calculateDoorToDoorRoute");
    expect(names).toContain("searchTrains");
    expect(names).not.toContain("executeAuthorizedBooking");
    expect(names).not.toContain("createPaymentOrder");
    expect(names).not.toContain("initiateRefund");
  });

  it("enforces safe defaults and bounds on DPDP user notification & retention consents", () => {
    const d = parseUserConsent(null);
    expect(d).toEqual(DEFAULT_USER_CONSENT);
    expect(d.smsAlerts).toBe(false);
    expect(d.whatsappAlerts).toBe(false);

    const custom = parseUserConsent({
      emailConfirmations: false,
      smsAlerts: true,
      whatsappAlerts: true,
      aiPreferenceMemory: false,
      dataRetentionDays: 180,
    });
    expect(custom.smsAlerts).toBe(true);
    expect(custom.dataRetentionDays).toBe(180);

    // Out-of-range retention falls back safely
    expect(parseUserConsent({ dataRetentionDays: 5 }).dataRetentionDays).toBe(365);
  });
});
