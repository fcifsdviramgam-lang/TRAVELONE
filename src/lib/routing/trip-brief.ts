// Converts a small set of explicit phrases into editable inputs. No provider call.
export interface TripBrief {
  origin?: string;
  destination?: string;
  travelDate?: string;
  requiredArrivalTime?: string;
  adults?: number;
  luggage?: "light" | "medium" | "heavy";
  budgetInr?: number;
  avoidFlights?: true;
  maxTransfers?: number;
  maxWalkKm?: number;
  accessibleOnly?: true;
}
const area = /^[\p{L}\p{N}\p{M} .()'’/-]{2,100}$/u;
const filterStart = /(?:\s+|[,;])(?:under\b|below\b|budget\b|up to\b|no\b|avoid\b|without\b|max(?:imum)?\b|minimal\b|less\b|least\b|wheelchair\b|accessible\b|direct(?:\s+only)?\b|on\b|tomorrow\b|today\b|next\b|by\b|₹|inr\b|rs\.?\s*\d)/iu;

function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function parseTripBrief(input: string, today = new Date()): TripBrief {
  const text = input.slice(0, 360).trim().replace(/\s+/gu, " ");
  const drafts: TripBrief = {};
  const trip = text.match(/\bfrom\s+(.+?)(?:\s+and get me)?\s+(?:to|→)\s+(.+?)(?=\s+(?:under\b|below\b|budget\b|up to\b|no\b|avoid\b|without\b|max(?:imum)?\b|minimal\b|less\b|least\b|wheelchair\b|accessible\b|direct\b|on\b|tomorrow\b|today\b|next\b|by\b|₹|inr\b|rs\.?\s*\d)|[,;.!?]|$)/iu)
    || text.match(/^(?:plan (?:a |my )?(?:trip )?|travel )?(.+?)\s+(?:to|→)\s+(.+?)(?=\s+(?:under\b|below\b|budget\b|up to\b|no\b|avoid\b|without\b|max(?:imum)?\b|minimal\b|less\b|least\b|wheelchair\b|accessible\b|direct\b|on\b|tomorrow\b|today\b|next\b|by\b|₹|inr\b|rs\.?\s*\d)|[,;.!?]|$)/iu);
  if (trip) {
    const a = trip[1].replace(/^from\s+/i, "").trim();
    const b = trip[2].split(filterStart, 1)[0].split(/[,;]/, 1)[0].trim().replace(/[.!?]+$/, "");
    if (area.test(a) && area.test(b) && a.toLowerCase() !== b.toLowerCase()) {
      drafts.origin = a;
      drafts.destination = b;
    }
  }
  const datePhrase = text.match(/\b(day after tomorrow|tomorrow|today|next day|\d{4}-\d{2}-\d{2})\b/iu)?.[1]?.toLowerCase();
  if (datePhrase) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (datePhrase === "tomorrow") date.setDate(date.getDate() + 1);
    else if (datePhrase === "day after tomorrow") date.setDate(date.getDate() + 2);
    else if (datePhrase === "next day") date.setDate(date.getDate() + 1);
    else if (datePhrase !== "today") {
      const [year, month, day] = datePhrase.split("-").map(Number);
      date.setFullYear(year, month - 1, day);
      if (localDate(date) !== datePhrase) date.setTime(Number.NaN);
    }
    if (Number.isFinite(date.getTime())) drafts.travelDate = localDate(date);
  }
  const clock = text.match(/\b(?:arrive\s+)?by\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=\s|[,;.!?]|$)/iu);
  if (clock) {
    let hour = Number(clock[1]) % 12;
    if (clock[3].toLowerCase().startsWith("p")) hour += 12;
    const minute = Number(clock[2] || 0);
    if (minute < 60) drafts.requiredArrivalTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }
  const adults = text.match(/\b(\d{1,2}|one|two|three|four|five)\s+adults?\b/iu);
  if (adults) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
    const count = words[adults[1].toLowerCase()] ?? Number(adults[1]);
    if (count >= 1 && count <= 20) drafts.adults = count;
  }
  if (/\b(?:no luggage|without luggage|no bags?|carry[ -]?on only)\b/iu.test(text)) drafts.luggage = "light";
  else if (/\b(?:heavy luggage|large bags?|three or more suitcases|[2-9]\s+(?:suitcases?|bags?))\b/iu.test(text)) drafts.luggage = "heavy";
  else if (/\b(?:one|1|a|single)\s+(?:suitcase|bag)\b/iu.test(text)) drafts.luggage = "medium";
  // Only INR or an unqualified budget. Refuse other currency/suffixes rather than misprice them.
  const budget = text.match(/\b(?:under|below|up to|budget(?: cap)?(?:\s+of)?)[ :]+(?:₹\s*|INR\s*|Rs\.?\s*)?(\d[\d,]*(?:\.\d{1,2})?)(?:\s*([kK])\b)?(?=\s*(?:[,;.!?]|$|INR\b|rupees?\b|range\b|no\b|avoid\b|without\b|minimal\b|max\b|and\b))/iu);
  if (budget) {
    const amount = Number(budget[1].replaceAll(",", "")) * (budget[2] ? 1000 : 1);
    if (amount >= 1 && amount <= 10_000_000) drafts.budgetInr = amount;
  }
  if (/\b(?:no|avoid|without)\s+(?:any\s+)?(?:flights?|flying|planes?)\b/i.test(text)) drafts.avoidFlights = true;
  if (/\b(?:nonstop|non-stop|no transfers?|direct only)\b/i.test(text)) drafts.maxTransfers = 0;
  const transfers = text.match(/\b(?:max(?:imum)?|at most|up to)\s+([0-6]|one|two|three)\s+(?:transfers?|changes?)\b/i);
  if (transfers) drafts.maxTransfers = Math.min(drafts.maxTransfers ?? 6,
    ({ one: 1, two: 2, three: 3 } as Record<string, number>)[transfers[1].toLowerCase()] ?? Number(transfers[1]));
  if (/\b(?:minimal|less|least|little) walking\b/i.test(text)) drafts.maxWalkKm = 0.5;
  const walking = text.match(/\b(?:no more than|under|up to|max(?:imum)?)\s*(\d+(?:\.\d+)?)\s*(km|metres?|meters?|m)\s+(?:of\s+)?walk(?:ing)?\b/i);
  if (walking) {
    const km = Number(walking[1]) / (walking[2].toLowerCase() === "km" ? 1 : 1000);
    if (km <= 10) drafts.maxWalkKm = km;
  }
  if (/\b(?:wheelchair(?:[ -]accessible)?|accessible only)\b/i.test(text) &&
      !/\b(?:no|without|not)\s+(?:a\s+)?(?:wheelchair|accessible)\b/i.test(text)) drafts.accessibleOnly = true;
  return drafts;
}
