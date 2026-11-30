export async function sendMobileOtpSms(params: {
  phone: string;
  otp: string;
}): Promise<{ delivered: boolean; mode: "unavailable" | "dev-preview" }> {
  // No production SMS gateway is implemented in this repository. Never claim
  // delivery based only on environment-variable presence and never log an OTP.
  void params;
  if (process.env.NODE_ENV === "production") {
    return { delivered: false, mode: "unavailable" };
  }

  return { delivered: false, mode: "dev-preview" };
}
