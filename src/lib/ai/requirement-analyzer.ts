import { z } from "zod";
import { indiaDate, indiaTimeMs } from "@/lib/routing/india-time";
import { parseTripBrief } from "@/lib/routing/trip-brief";
import { TRANSPORT_MODES, type TransportMode } from "@/lib/providers/types";
import { INDIAN_HUBS, explicitMumbaiAirport, resolveHub } from "@/lib/providers/hubs";

export interface AnalyzedTravelRequirements {
  pickupAddress: string | null;
  destinationAddress: string | null;
  departureDate: string; // YYYY-MM-DD
  departureTime: string; // HH:MM
  expectedArrivalTime: string | null;
  tripType: "one_way" | "round_trip";
  returnDate: string | null;
  adults: number;
  children: number;
  seniors: number;
  maxBudgetInr: number | null;
  preferredModes: TransportMode[];
  avoidModes: TransportMode[];
  preferredClass: string | null;
  preferAc: boolean;
  luggage: "light" | "medium" | "heavy";
  accessibleOnly: boolean;
  maxWalkKm: number | null;
  maxTransfers: number | null;
  foodPreference: string | null;
  refundableOnly: boolean;
  preferredOperators: string[];
  missingEssentialFields: string[];
  followUpQuestions: string[];
  analysisSource: "deterministic" | "hybrid-llm";
  summary: string;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const tripMode = z.custom<TransportMode>(value => typeof value === "string" && Object.hasOwn(TRANSPORT_MODES, value));
const tripDate = z.string().refine(date => Number.isFinite(indiaTimeMs(date, "00:00")));
const tripTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const tripContextSchema = z.object({
  pickupAddress: z.string().max(200).nullable(), destinationAddress: z.string().max(200).nullable(),
  departureDate: tripDate, departureTime: tripTime, expectedArrivalTime: tripTime.nullable(),
  tripType: z.enum(["one_way", "round_trip"]), returnDate: tripDate.nullable(),
  adults: z.number().int().min(0).max(20), children: z.number().int().min(0).max(15), seniors: z.number().int().min(0).max(15),
  maxBudgetInr: z.number().positive().max(10_000_000).nullable(),
  preferredModes: z.array(tripMode).max(18), avoidModes: z.array(tripMode).max(18),
  luggage: z.enum(["light", "medium", "heavy"]), accessibleOnly: z.boolean(), refundableOnly: z.boolean(),
  maxWalkKm: z.number().min(0).max(10).nullable(), maxTransfers: z.number().int().min(0).max(6).nullable(),
});

function resolveNextWeekday(dayName: string): string {
  const target = WEEKDAYS.indexOf(dayName.toLowerCase());
  const now = new Date();
  const weekday = new Date(indiaDate(now)).getUTCDay();
  return indiaDate(now, (target - weekday + 7) % 7 || 7);
}

// Hindi / Gujarati city aliases mapped cleanly to canonical Indian city names
const MULTILINGUAL_CITY_MAP: Record<string, string> = {
  "अहमदाबाद": "Ahmedabad",
  "અમદાવાદ": "Ahmedabad",
  "मुंबई": "Mumbai",
  "મુંબઈ": "Mumbai",
  "दिल्ली": "Delhi",
  "દિલ્હી": "Delhi",
  "सूरत": "Surat",
  "સુરત": "Surat",
  "मेहसाणा": "Mehsana",
  "મહેસાણા": "Mehsana",
  "पालनपुर": "Palanpur",
  "પાલનપુર": "Palanpur",
  "उदयपुर": "Udaipur",
  "ઉદયપુર": "Udaipur",
  "जयपुर": "Jaipur",
  "જયપુર": "Jaipur",
  "पुणे": "Pune",
  "बेंगलुरु": "Bengaluru",
  "गोवा": "Goa",
  "वडोदरा": "Vadodara",
  "વડોદરા": "Vadodara",
  "गांधीधाम": "Gandhidham",
  "ગાંધીધામ": "Gandhidham",
};

function normalizeMultilingualCities(input: string): string {
  let out = input;
  for (const [native, eng] of Object.entries(MULTILINGUAL_CITY_MAP)) {
    out = out.split(native).join(eng);
  }
  return out;
}

export function analyzeNaturalLanguageTripRequest(prompt: string, previous?: z.infer<typeof tripContextSchema>): AnalyzedTravelRequirements {
  const clean = normalizeMultilingualCities(prompt.trim());
  const lower = clean.toLowerCase();

  let pickupAddress: string | null = null;
  let destinationAddress: string | null = null;

  // Pattern 1: English "from X to Y"
  const fromToMatch = clean.match(
    /from\s+(.+?)\s+to\s+(.+?)(?:\s+(?:tomorrow|today|day after|on\s+\d|next|before|by|under|within|budget|for\s+\d|returning|return|\.|,|$))/i
  );
  // Pattern 2: Hinglish/Hindi "X se Y" or "X થી Y"
  const hinglishMatch = !fromToMatch
    ? clean.match(/([A-Za-z][A-Za-z\s]{1,35}?)\s+(?:se|से|થી)\s+([A-Za-z][A-Za-z\s]{1,35}?)(?=\s+(?:jaana|jana|kal|aaj|आज|कल|આજે|કાલે|tomorrow|today|under|budget|ke|sunday|monday|tuesday|wednesday|thursday|friday|saturday)|[,.!?]|$)/i)
    : null;

  if (fromToMatch) {
    pickupAddress = fromToMatch[1]
      .replace(/^(?:my\s+home\s+in|home\s+in|my\s+office\s+in|a\s+hotel\s+in)\s+/i, "")
      .trim();
    destinationAddress = fromToMatch[2]
      .replace(/^(?:a\s+hotel\s+in|hotel\s+in)\s+/i, "")
      .replace(/[?.!,]+$/, "")
      .trim();
  } else if (hinglishMatch) {
    pickupAddress = hinglishMatch[1].trim();
    destinationAddress = hinglishMatch[2].trim();
  }

  // Date parsing (ISO, DD/MM/YYYY, today/aaj, tomorrow/kal, day of week)
  const explicitDate = clean.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
  const dmyMatch = clean.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  const weekdayMatch = lower.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  const statedDate = explicitDate || (dmyMatch ? `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}` : null);
  let departureDate = statedDate || (weekdayMatch ? resolveNextWeekday(weekdayMatch[1])
    : /\b(?:today|aaj)\b|आज|આજે/i.test(lower) ? indiaDate()
    : /day after|parso|परसों|પરમદિવસ/i.test(lower) ? indiaDate(new Date(), 2)
    : indiaDate(new Date(), 1));

  let departureTime = "07:00";
  const explicitDeparture = clean.match(/\b(?:leave|depart|pickup|pick up|start)(?:\s+at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  const parsedDeparture = parseClock(explicitDeparture);
  if (parsedDeparture) departureTime = parsedDeparture;
  else if (lower.includes("evening") || lower.includes("night") || lower.includes("overnight") || lower.includes("raat")) {
    departureTime = "21:00";
  } else if (lower.includes("afternoon") || lower.includes("dopahar")) {
    departureTime = "14:00";
  } else if (lower.includes("early morning")) {
    departureTime = "05:30";
  }

  const briefing = parseTripBrief(clean);
  const parsedArrivalTime = briefing.requiredArrivalTime ?? parseClock(
    clean.match(/\b(?:(?:reach|arrive)(?:\s+by|\s+at)?|before|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b(?![\d:/-])/i)
  );
  const prior = pickupAddress && destinationAddress ? null : previous;
  if (prior) {
    pickupAddress ??= prior.pickupAddress;
    destinationAddress ??= prior.destinationAddress;
    if (!statedDate && !weekdayMatch && !/today|tomorrow|day after|aaj|kal|parso|आज|कल|આજે|કાલે/i.test(lower)) {
      departureDate = prior.departureDate;
    }
    if (!parsedDeparture && !/morning|afternoon|evening|night|raat|dopahar/i.test(lower)) {
      departureTime = prior.departureTime;
    }
  }
  if (!prior && !pickupAddress && !destinationAddress && briefing.origin && briefing.destination &&
      [briefing.origin, briefing.destination].every(place => INDIAN_HUBS.includes(resolveHub(place).hub) || explicitMumbaiAirport(place))) {
    pickupAddress = briefing.origin;
    destinationAddress = briefing.destination;
  }
  const expectedArrivalTime = parsedArrivalTime ?? prior?.expectedArrivalTime ?? null;

  const tripType: "one_way" | "round_trip" =
    /\b(?:round[ -]trip|return(?:ing)?)\b/i.test(lower)
      ? "round_trip"
      : /\bone[ -]way\b/i.test(lower) ? "one_way" : prior?.tripType ?? "one_way";
  const explicitReturnDate = clean.match(/\breturn(?:ing)?(?:\s+on)?\s+(\d{4}-\d{2}-\d{2})\b/i)?.[1];
  const validDeparture = Number.isFinite(indiaTimeMs(departureDate, departureTime));
  const returnDate = tripType === "round_trip" ? explicitReturnDate ?? prior?.returnDate ??
    (validDeparture ? new Date(Date.parse(departureDate) + 2 * 86_400_000).toISOString().slice(0, 10) : null) : null;

  const isFamily = lower.includes("family");
  const isElderly = /elderly|senior|parents|grandparents/i.test(lower);
  const adultCount = readPassengerCount(clean, "adults?|passengers?|people|persons?|travelers?|log", 20);
  const childCount = readPassengerCount(clean, "children|child|kids?", 15);
  const seniorCount = readPassengerCount(clean, "seniors?|elderly(?: passengers?)?", 15);
  let adults = adultCount ?? (isFamily ? 2 : prior?.adults ?? (isElderly ? 0 : 1));
  const children = childCount ?? (isFamily ? 2 : prior?.children ?? 0);
  const seniors = seniorCount ?? (isElderly ? 2 : prior?.seniors ?? 0);
  if (adults === 0 && seniors === 0 && children === 0) adults = 1;

  const budgetMatch = clean.match(/(?:budget(?:\s+is|\s+of)?|under|within|below|max|ke\s+andar)\s*[:=]?\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)(?!\d|[,.]\d)/i);
  const budget = budgetMatch ? Number(budgetMatch[1].replace(/,/g, "")) : null;
  const maxBudgetInr = briefing.budgetInr ?? (budget !== null && budget > 0 && budget <= 10_000_000 ? budget : prior?.maxBudgetInr ?? null);

  const preferredModes: TransportMode[] = [];
  const avoidModes: TransportMode[] = [];
  if (/\b(?:avoid|no|without)\s+flight/i.test(lower)) avoidModes.push("flight");
  else if (/\bflight|fly\b/i.test(lower)) preferredModes.push("flight");
  if (/\btrain|railway|rail\b/i.test(lower)) preferredModes.push("train");
  if (/\bbus|volvo|sleeper\b/i.test(lower)) preferredModes.push("private_bus");
  if (/\bcab|taxi\b/i.test(lower)) preferredModes.push("cab");

  const preferAc = /\bac\b|air\s*condition/i.test(lower);
  const preferredClass = /\b1a\b/i.test(lower)
    ? "1A First AC"
    : /\b2a\b/i.test(lower)
    ? "2A AC Tier"
    : /\b3a\b/i.test(lower)
    ? "3A AC Tier"
    : lower.includes("business")
    ? "Business"
    : preferAc
    ? "AC"
    : null;

  const accessibleOnly = /wheelchair|accessible|disability|reduced\s+mobility/i.test(lower);
  const minWalk = /minimiz\w*\s+walk|minimal\s+walk|less\s+walk|no\s+walk|elderly|senior/i.test(lower);
  const minWaiting = /minimum\s+wait|less\s+wait|direct|no\s+transfer|minimum\s+transfer/i.test(lower);
  const refundableOnly = /\brefundable\b|free\s+cancel/i.test(lower) && !/\bnon[- ]refundable\b/i.test(lower);
  const luggage: "light" | "medium" | "heavy" = /heavy\s+luggage|lot\s+of\s+bags|family/i.test(lower)
    ? "heavy"
    : /backpack|light\s+luggage/i.test(lower)
    ? "light"
    : prior?.luggage ?? "medium";

  const foodPreference = lower.includes("jain")
    ? "Jain Meal"
    : /\bveg|vegetarian\b/i.test(lower)
    ? "Vegetarian"
    : null;

  const preferredOperators: string[] = [];
  for (const op of ["IndiGo", "Air India", "Akasa", "IRCTC", "GSRTC", "Uber", "Ola", "Rapido"]) {
    if (lower.includes(op.toLowerCase())) preferredOperators.push(op);
  }

  const missingEssentialFields: string[] = [];
  const followUpQuestions: string[] = [];
  if (!pickupAddress) {
    missingEssentialFields.push("pickupAddress");
    followUpQuestions.push("What is your exact pickup city or doorstep address?");
  }
  if (!destinationAddress) {
    missingEssentialFields.push("destinationAddress");
    followUpQuestions.push("What is your destination city, station, airport, or hotel address?");
  }

  if (!validDeparture || indiaTimeMs(departureDate, departureTime) <= Date.now()) {
    missingEssentialFields.push("departureDate");
    followUpQuestions.push("What future date and time should you leave (IST)?");
  }

  const summary =
    pickupAddress && destinationAddress
      ? `Parsed ${tripType.replace("_", " ")} trip from ${pickupAddress} to ${destinationAddress} on ${departureDate} (${departureTime} IST) for ${adults + children + seniors} traveler(s)${
          maxBudgetInr ? ` under ₹${maxBudgetInr.toLocaleString("en-IN")}` : ""
        }${expectedArrivalTime ? `, target arrival before ${expectedArrivalTime}` : ""}${
          preferAc ? ", AC preferred" : ""
        }${refundableOnly ? ", refundable only" : ""}.`
      : "Add the missing trip details to preview planning options.";

  return {
    pickupAddress,
    destinationAddress,
    departureDate,
    departureTime,
    expectedArrivalTime,
    tripType,
    returnDate,
    adults,
    children,
    seniors,
    maxBudgetInr,
    preferredModes: (preferredModes.length ? preferredModes : prior?.preferredModes ?? []).filter(mode => !avoidModes.includes(mode)),
    avoidModes: [...new Set([...(prior?.avoidModes ?? []).filter(mode => !preferredModes.includes(mode)), ...avoidModes])],
    preferredClass,
    preferAc,
    luggage,
    accessibleOnly: accessibleOnly || (prior?.accessibleOnly ?? false),
    maxWalkKm: briefing.maxWalkKm ?? (minWalk ? 0.5 : prior?.maxWalkKm ?? null),
    maxTransfers: briefing.maxTransfers ?? (minWaiting ? 1 : prior?.maxTransfers ?? null),
    foodPreference,
    refundableOnly: refundableOnly || (prior?.refundableOnly ?? false),
    preferredOperators,
    missingEssentialFields,
    followUpQuestions,
    analysisSource: "deterministic",
    summary,
  };
}

function parseClock(match: RegExpMatchArray | null): string | null {
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  const meridiem = match[3]?.toLowerCase();
  if (minute >= 60 || (meridiem ? hour < 1 || hour > 12 : hour >= 24)) return null;
  if (meridiem) hour = (hour % 12) + (meridiem === "pm" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function readPassengerCount(text: string, categories: string, max: number): number | null {
  const words = ["zero", "one", "two", "three", "four", "five"];
  const value = text.match(new RegExp(`\\b(\\d{1,2}|${words.join("|")})\\s+(?:${categories})\\b`, "i"))?.[1].toLowerCase();
  if (!value) return null;
  return Math.min(max, words.includes(value) ? words.indexOf(value) : Number(value));
}

const llmExtractSchema = z.object({
  pickupAddress: z.string().trim().min(2).max(200).nullable().optional(),
  destinationAddress: z.string().trim().min(2).max(200).nullable().optional(),
}).strict();

export async function analyzeTripRequestHybrid(
  prompt: string,
  useGemini = false
): Promise<AnalyzedTravelRequirements> {
  const base = analyzeNaturalLanguageTripRequest(prompt);
  if (!useGemini || (base.pickupAddress && base.destinationAddress)) return base;

  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return base;
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        signal: AbortSignal.timeout(3500),
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: "Extract pickupAddress and destinationAddress as literal substrings of the trip request. Return JSON only. Use null for unstated locations." }] },
          contents: [{ role: "user", parts: [{ text: prompt.slice(0, 1500) }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 256, responseMimeType: "application/json" },
        }),
      }
    );
    if (!res.ok) return base;
    const response = await res.json();
    const raw: unknown = response?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof raw !== "string" || raw.length > 800) return base;
    const parsed = llmExtractSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return base;

    const userText = prompt.toLowerCase();
    const grounded = (value?: string | null) => value && userText.includes(value.toLowerCase()) ? value : null;
    const pickupAddress = base.pickupAddress ?? grounded(parsed.data.pickupAddress);
    const destinationAddress = base.destinationAddress ?? grounded(parsed.data.destinationAddress);
    if (pickupAddress === base.pickupAddress && destinationAddress === base.destinationAddress) return base;
    const unresolved = base.missingEssentialFields.map((field, i) => ({ field, question: base.followUpQuestions[i] }))
      .filter(({ field }) => (field !== "pickupAddress" || !pickupAddress) && (field !== "destinationAddress" || !destinationAddress));
    return {
      ...base,
      pickupAddress,
      destinationAddress,
      missingEssentialFields: unresolved.map(({ field }) => field),
      followUpQuestions: unresolved.map(({ question }) => question),
      analysisSource: "hybrid-llm",
      summary: pickupAddress && destinationAddress
        ? `Draft from ${pickupAddress} to ${destinationAddress} on ${base.departureDate} at ${base.departureTime} IST.`
        : base.summary,
    };
  } catch {
    return base;
  }
}
