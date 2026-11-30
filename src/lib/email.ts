export async function sendPasswordResetEmail(params: {
  to: string;
  resetUrl: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM || "Travel One <noreply@travelone.app>";
  if (!apiKey) return false;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: "Reset your TravelOne password",
        text: `Reset your TravelOne password using this link, which expires in 30 minutes.\n\n${params.resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      }),
    });
    if (!response.ok) console.warn("Password reset email delivery rejected", { status: response.status });
    return response.ok;
  } catch {
    console.warn("Password reset email delivery unavailable");
    return false;
  }
}
