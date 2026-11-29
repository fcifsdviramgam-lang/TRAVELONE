// Converts a small set of explicit phrases into editable inputs. No provider call.
export interface TripBrief {
  origin?: string;
  destination?: string;
  budgetInr?: number;
  avoidFlights?: true;
  maxTransfers?: number;
  maxWalkKm?: number;
  accessibleOnly?: true;
}
const area = /^[\p{L}\p{N}\p{M} .()'’/-]{2,100}$/u;
const filterStart = /(?:\s+|[,;])(?:under\b|below\b|budget\b|up to\b|no\b|avoid\b|without\b|max(?:imum)?\b|minimal\b|less\b|least\b|wheelchair\b|accessible\b|direct(?:\s+only)?\b|on\b|tomorrow\b|today\b|next\b|by\b|₹|inr\b|rs\.?\s*\d)/iu;

export function parseTripBrief(input: string): TripBrief {
  const text = input.slice(0, 360).trim().replace(/\s+/gu, " ");
  const drafts: TripBrief = {};
  const trip = text.match(/^(?:plan (?:a |my )?(?:trip )?|(?:i want to travel |travel )?from )?(.+?)\s+(?:to|→)\s+(.+)$/iu);
  if (trip) {
    const a = trip[1].replace(/^from\s+/i, "").trim();
    const b = trip[2].split(filterStart, 1)[0].split(/[,;]/, 1)[0].trim().replace(/[.!?]+$/, "");
    if (area.test(a) && area.test(b) && a.toLowerCase() !== b.toLowerCase()) {
      drafts.origin = a;
      drafts.destination = b;
    }
  }
  // Only INR or an unqualified budget. Refuse other currency/suffixes rather than misprice them.
  const budget = text.match(/\b(?:under|below|up to|budget(?: cap)?(?:\s+of)?)[ :]+(?:₹\s*|INR\s*|Rs\.?\s*)?(\d[\d,]*(?:\.\d{1,2})?)(?:\s*([kK])\b)?(?![\d.,])(?=\s*(?:[,;.!?]|$|INR\b|rupees?\b|range\b|no\b|avoid\b|without\b|minimal\b|max\b|and\b))/iu);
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
