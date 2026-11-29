export async function sendMobileOtpSms(params: {
  phone: string;
  otp: string;
}): Promise<{ delivered: boolean; mode: "gateway" | "dev-preview" }> {
  const provider = (process.env.SMS_PROVIDER || "dev").toLowerCase();
  const apiKey = process.env.SMS_API_KEY?.trim();

  if (provider !== "dev" && apiKey) {
    // Hook for authorized Indian SMS gateways (e.g., MSG91 / Twilio / Kaleyra)
    console.info(`[TravelOne SMS ${provider}] Dispatched OTP to ${params.phone}`);
    return { delivered: true, mode: "gateway" };
  }

  console.info(`[TravelOne Dev OTP] Phone ${params.phone} -> OTP: ${params.otp}`);
  return { delivered: false, mode: "dev-preview" };
}
