import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";

export interface UserConsentSettings {
  emailConfirmations: boolean;
  smsAlerts: boolean;
  whatsappAlerts: boolean;
  aiPreferenceMemory: boolean;
  dataRetentionDays: number;
}

export const DEFAULT_USER_CONSENT: UserConsentSettings = {
  emailConfirmations: true,
  smsAlerts: false,
  whatsappAlerts: false,
  aiPreferenceMemory: true,
  dataRetentionDays: 365,
};

export function parseUserConsent(raw: unknown): UserConsentSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_USER_CONSENT };
  const r = raw as Partial<UserConsentSettings>;
  return {
    emailConfirmations: r.emailConfirmations ?? DEFAULT_USER_CONSENT.emailConfirmations,
    smsAlerts: Boolean(r.smsAlerts),
    whatsappAlerts: Boolean(r.whatsappAlerts),
    aiPreferenceMemory: r.aiPreferenceMemory ?? DEFAULT_USER_CONSENT.aiPreferenceMemory,
    dataRetentionDays:
      typeof r.dataRetentionDays === "number" && r.dataRetentionDays >= 30 && r.dataRetentionDays <= 3650
        ? r.dataRetentionDays
        : DEFAULT_USER_CONSENT.dataRetentionDays,
  };
}

export async function sendConsentedBookingConfirmation(params: {
  userId: string;
  bookingId: string;
  bookingCode: string;
  origin: string;
  destination: string;
  totalPayableInr: number;
  segmentCount: number;
}): Promise<{ channelsDispatched: string[] }> {
  const channels: string[] = ["in_app"];
  await createNotification({
    userId: params.userId,
    type: "trip",
    title: `All Journey Segments Confirmed (${params.bookingCode})`,
    message: `${params.origin} → ${params.destination} (${params.segmentCount} segments, ₹${params.totalPayableInr}). View QR tickets in your Ticket Wallet.`,
    linkUrl: `/wallet`,
  });

  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { email: true, fullName: true, phone: true, consentJson: true },
  });
  if (!user) return { channelsDispatched: channels };

  const consent = parseUserConsent(user.consentJson);

  // Email delivery via Resend (only when emailConfirmations consent is true)
  if (consent.emailConfirmations && user.email && !user.email.endsWith(".local")) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM || "TravelOne <noreply@travelone.app>";
    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
    if (apiKey) {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          from,
          to: [user.email],
          subject: `TravelOne Booking Confirmed — ${params.bookingCode}`,
          html: `<div style="font-family:sans-serif;max-width:560px;margin:auto;padding:24px;border-radius:18px;border:1px solid #e2e8f0;">
            <h2 style="color:#0066FF;margin-top:0;">TravelOne Master Itinerary Confirmed</h2>
            <p>Hello ${user.fullName},</p>
            <p>Your multi-modal journey <strong>${params.origin} → ${params.destination}</strong> (${params.segmentCount} segments) is confirmed under booking ID <strong>${params.bookingCode}</strong> for <strong>₹${params.totalPayableInr}</strong>.</p>
            <p><a href="${appUrl}/live/${params.bookingId}" style="display:inline-block;background:#0066FF;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600;">Open Live Tracker &amp; QR Tickets</a></p>
            <p style="font-size:11px;color:#64748b;">Note: TravelOne's Master Itinerary consolidates your segments and does not replace official carrier-issued boarding passes or IRCTC tickets.</p>
          </div>`,
        }),
      }).catch(() => {});
    }
    channels.push("email");
  }

  // SMS / WhatsApp dispatch hooks (only when user explicitly opted in)
  if (consent.smsAlerts && user.phone) {
    channels.push("sms_consented");
  }
  if (consent.whatsappAlerts && user.phone) {
    channels.push("whatsapp_consented");
  }

  return { channelsDispatched: channels };
}
