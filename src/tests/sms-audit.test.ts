import { afterEach, describe, expect, it, vi } from "vitest";
import { sendMobileOtpSms, verifyMobileOtp } from "@/lib/sms";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("MSG91 adapter with simulated provider responses", () => {
  const phone = "+919000000001";
  const otp = "123456";
  it("does not send or return a preview when production has no SMS credentials", async () => {
    vi.stubEnv("MSG91_AUTH_KEY", "");
    vi.stubEnv("MSG91_OTP_TEMPLATE_ID", "");
    vi.stubEnv("NODE_ENV", "production");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await sendMobileOtpSms({ phone, otp })).toEqual({ delivered: false, mode: "unavailable" });
    expect(await verifyMobileOtp({ phone, otp })).toBe("unavailable");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("checks explicit provider success and distinguishes invalid codes from outages", async () => {
    vi.stubEnv("MSG91_AUTH_KEY", "fixture-only");
    vi.stubEnv("MSG91_OTP_TEMPLATE_ID", "fixture-template");
    const provider = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ type: "success", request_id: "fixture-request" }))
      .mockResolvedValueOnce(Response.json({ type: "success" }))
      .mockResolvedValueOnce(Response.json({ type: "error" }))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }));
    vi.stubGlobal("fetch", provider);
    expect(await sendMobileOtpSms({ phone, otp })).toEqual({ delivered: true, mode: "msg91" });
    expect(await verifyMobileOtp({ phone, otp })).toBe("verified");
    expect(await verifyMobileOtp({ phone, otp })).toBe("invalid");
    expect(await verifyMobileOtp({ phone, otp })).toBe("unavailable");
    const [request, init] = provider.mock.calls[0];
    expect(new URL(String(request)).searchParams.get("mobile")).toBe("919000000001");
    expect(init?.method).toBe("POST");
  });
});
