export async function sendPasswordResetEmail(params: {
  to: string;
  fullName: string;
  resetUrl: string;
}): Promise<{ delivered: boolean; mode: "resend" | "dev-log" }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || "Travel One <noreply@travelone.app>";

  if (apiKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          from,
          to: [params.to],
          subject: "Reset your Travel One password",
          html: `
            <div style="font-family:sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
              <h2 style="margin-top:0;color:#1d4ed8;">Travel One Password Reset</h2>
              <p>Hello ${params.fullName},</p>
              <p>Click the button below to reset your password. This link expires in 30 minutes.</p>
              <p style="margin:24px 0;">
                <a href="${params.resetUrl}" style="background:#1d4ed8;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">
                  Reset Password
                </a>
              </p>
              <p style="font-size:12px;color:#64748b;">If you did not request this, you can safely ignore this email.</p>
            </div>
          `,
        }),
      });
      if (res.ok) {
        return { delivered: true, mode: "resend" };
      }
    } catch (err) {
      console.error("Resend email delivery failed:", err);
    }
  }

  console.info(`[Travel One Dev Email] Password reset for ${params.to}: ${params.resetUrl}`);
  return { delivered: false, mode: "dev-log" };
}
