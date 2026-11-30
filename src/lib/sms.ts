type Msg91Config = {
  authKey: string;
  templateId: string;
};

export type OtpVerificationResult = "verified" | "invalid" | "unavailable";

const MSG91_API = "https://control.msg91.com/api/v5/otp";

function getMsg91Config(): Msg91Config | null {
  const authKey = process.env.MSG91_AUTH_KEY?.trim();
  const templateId = process.env.MSG91_OTP_TEMPLATE_ID?.trim();
  if (!authKey || !templateId) return null;
  return { authKey, templateId };
}

export function isMsg91Configured(): boolean {
  return getMsg91Config() !== null;
}

function toMsg91Mobile(phone: string): string {
  // MSG91 expects the international number without the leading plus sign.
  return phone.startsWith("+") ? phone.slice(1) : phone;
}

async function readProviderResponse(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function sendMobileOtpSms(params: {
  phone: string;
  otp: string;
}): Promise<{ delivered: boolean; mode: "msg91" | "unavailable" | "dev-preview" }> {
  const config = getMsg91Config();
  if (config) {
    const url = new URL(MSG91_API);
    url.searchParams.set("template_id", config.templateId);
    url.searchParams.set("mobile", toMsg91Mobile(params.phone));
    url.searchParams.set("otp_length", "6");
    url.searchParams.set("otp_expiry", "10");

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          authkey: config.authKey,
          "content-type": "application/json",
        },
        body: "{}",
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      });
      const body = await readProviderResponse(response);
      if (response.ok && body?.type === "success" && typeof body.request_id === "string") {
        return { delivered: true, mode: "msg91" };
      }
    } catch {
      // Keep provider credentials and response bodies out of application logs.
    }

    return { delivered: false, mode: "unavailable" };
  }

  if (process.env.NODE_ENV === "production") {
    return { delivered: false, mode: "unavailable" };
  }

  // Local-only preview. The OTP is never logged or returned in production.
  void params.phone;
  return { delivered: false, mode: "dev-preview" };
}

export async function verifyMobileOtp(params: {
  phone: string;
  otp: string;
}): Promise<OtpVerificationResult> {
  const config = getMsg91Config();
  if (!config) return "unavailable";

  const url = new URL(`${MSG91_API}/verify`);
  url.searchParams.set("mobile", toMsg91Mobile(params.phone));
  url.searchParams.set("otp", params.otp);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { authkey: config.authKey },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const body = await readProviderResponse(response);
    if (!response.ok) return "unavailable";
    // MSG91 can return HTTP 200 for an invalid/expired code; inspect `type`.
    return body?.type === "success" ? "verified" : "invalid";
  } catch {
    return "unavailable";
  }
}
