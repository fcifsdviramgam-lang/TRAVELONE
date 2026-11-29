function toIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

export function generateJourneyIcsCalendar(params: {
  bookingCode: string;
  origin: string;
  destination: string;
  segments: {
    segmentOrder: number;
    mode: string;
    providerName: string;
    providerBookingRef?: string | null;
    fromName: string;
    toName: string;
    scheduledDepartAt: Date;
    scheduledArriveAt: Date;
    platformOrGate?: string | null;
  }[];
}): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TravelOne//Autonomous Multimodal Platform//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  const stamp = toIcsUtc(new Date());
  for (const s of params.segments) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${params.bookingCode}-seg-${s.segmentOrder}@travelone.app`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${toIcsUtc(s.scheduledDepartAt)}`,
      `DTEND:${toIcsUtc(s.scheduledArriveAt)}`,
      `SUMMARY:${escapeIcs(`[TravelOne] ${s.mode.toUpperCase()}: ${s.fromName} to ${s.toName}`)}`,
      `LOCATION:${escapeIcs(s.fromName)}`,
      `DESCRIPTION:${escapeIcs(
        `Booking: ${params.bookingCode}\nProvider: ${s.providerName}\nRef/PNR: ${
          s.providerBookingRef || "Pending"
        }${s.platformOrGate ? `\nGate/Platform: ${s.platformOrGate}` : ""}\nNote: Carry official provider ticket alongside TravelOne master itinerary.`
      )}`,
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
