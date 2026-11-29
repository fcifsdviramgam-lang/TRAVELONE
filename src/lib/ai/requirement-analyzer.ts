import { z } from "zod";
import type { TransportMode } from "@/lib/providers/types";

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

function resolveNextWeekday(dayName: string): string {
  const target = WEEKDAYS.indexOf(dayName.toLowerCase());
  const now = new Date();
  if (target === -1) return new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const diff = (target - now.getDay() + 7) % 7 || 7;
  return new Date(now.getTime() + diff * 86400_000).toISOString().slice(0, 10);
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

export function analyzeNaturalLanguageTripRequest(prompt: string): AnalyzedTravelRequirements {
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
    ? clean.match(/([A-Za-z][A-Za-z\s]{1,35}?)\s+(?:se|से|થી)\s+([A-Za-z][A-Za-z\s]{1,35}?)(?:\s+(?:jaana|jana|kal|aaj|tomorrow|today|under|budget|ke|$))/i)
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
  const tomorrowDate = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const todayDate = new Date().toISOString().slice(0, 10);
  const isoDateMatch = clean.match(/\b(202\d-\d{2}-\d{2})\b/);
  const dmyMatch = clean.match(/\b(\d{2})\/(\d{2})\/(202\d)\b/);
  const weekdayMatch = lower.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);

  let departureDate = tomorrowDate;
  if (isoDateMatch) departureDate = isoDateMatch[1];
  else if (dmyMatch) departureDate = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  else if (weekdayMatch) departureDate = resolveNextWeekday(weekdayMatch[1]);
  else if (/\btoday|aaj|आज|આજે\b/i.test(lower)) departureDate = todayDate;
  else if (lower.includes("day after") || lower.includes("parso")) {
    departureDate = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
  }

  let departureTime = "07:00";
  if (lower.includes("evening") || lower.includes("night") || lower.includes("overnight") || lower.includes("raat")) {
    departureTime = "21:00";
  } else if (lower.includes("afternoon") || lower.includes("dopahar")) {
    departureTime = "14:00";
  } else if (lower.includes("early morning")) {
    departureTime = "05:30";
  }

  let expectedArrivalTime: string | null = null;
  const arriveMatch = clean.match(/(?:reach|arrive|before|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (arriveMatch) {
    let hr = Number(arriveMatch[1]);
    const min = arriveMatch[2] || "00";
    const mer = (arriveMatch[3] || "").toLowerCase();
    if (mer === "pm" && hr < 12) hr += 12;
    if (mer === "am" && hr === 12) hr = 0;
    expectedArrivalTime = `${String(hr).padStart(2, "0")}:${min}`;
  }

  const tripType: "one_way" | "round_trip" =
    lower.includes("round trip") || lower.includes("round-trip") || lower.includes("return")
      ? "round_trip"
      : "one_way";
  const returnDate =
    tripType === "round_trip"
      ? new Date(Date.parse(departureDate) + 2 * 86400_000).toISOString().slice(0, 10)
      : null;

  const paxNumMatch = clean.match(/\b(\d+)\s*(?:passengers|people|persons|adults|travelers|log)\b/i);
  const isFamily = lower.includes("family");
  const isElderly = /elderly|senior|parents|grandparents/i.test(lower);

  let adults = paxNumMatch ? Number(paxNumMatch[1]) : isFamily ? 2 : isElderly ? 0 : 1;
  const children = isFamily ? 2 : 0;
  const seniors = isElderly ? 2 : 0;
  if (adults === 0 && seniors === 0 && children === 0) adults = 1;

  const budgetMatch = clean.match(
    /(?:budget(?:\s+is)?|under|within|below|max|ke\s+andar)\s*(?:₹|rs\.?|inr)?\s*([\d,]+)/i
  );
  const maxBudgetInr = budgetMatch ? Number(budgetMatch[1].replace(/,/g, "")) : null;

  const preferredModes: TransportMode[] = [];
  const avoidModes: TransportMode[] = [];
  if (/\b(?:avoid|no|without)\s+flight/i.test(lower)) avoidModes.push("flight");
  else if (/\bflight|fly\b/i.test(lower)) preferredModes.push("flight");
  if (/\btrain|railway|rail\b/i.test(lower)) preferredModes.push("train");
  if (/\bbus|volvo|sleeper\b/i.test(lower)) preferredModes.push("private_bus");
  if (/\bcab|taxi\b/i.test(lower)) preferredModes.push("cab");

  const preferAc = /\bac\b|air\s*condition/i.test(lower);
  const preferredClass = lower.includes("1a")
    ? "1A First AC"
    : lower.includes("2a")
    ? "2A AC Tier"
    : lower.includes("3a")
    ? "3A AC Tier"
    : lower.includes("business")
    ? "Business"
    : preferAc
    ? "AC"
    : null;

  const accessibleOnly = /wheelchair|accessible|disability|reduced\s+mobility/i.test(lower);
  const minWalk = /minimiz\w*\s+walk|minimal\s+walk|less\s+walk|no\s+walk|elderly|senior/i.test(lower);
  const minWaiting = /minimum\s+wait|less\s+wait|direct|no\s+transfer|minimum\s+transfer/i.test(lower);
  const refundableOnly = /refundable|free\s+cancel/i.test(lower);
  const luggage: "light" | "medium" | "heavy" = /heavy\s+luggage|lot\s+of\s+bags|family/i.test(lower)
    ? "heavy"
    : /backpack|light\s+luggage/i.test(lower)
    ? "light"
    : "medium";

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

  const summary =
    pickupAddress && destinationAddress
      ? `Parsed ${tripType.replace("_", " ")} trip from ${pickupAddress} to ${destinationAddress} on ${departureDate} (${departureTime} IST) for ${adults + children + seniors} traveler(s)${
          maxBudgetInr ? ` under ₹${maxBudgetInr.toLocaleString("en-IN")}` : ""
        }${expectedArrivalTime ? `, target arrival before ${expectedArrivalTime}` : ""}${
          preferAc ? ", AC preferred" : ""
        }${refundableOnly ? ", refundable only" : ""}.`
      : "Please provide both pickup and destination locations so TravelOne AI can search live availability.";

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
    preferredModes,
    avoidModes,
    preferredClass,
    preferAc,
    luggage,
    accessibleOnly,
    maxWalkKm: minWalk ? 0.5 : null,
    maxTransfers: minWaiting ? 1 : null,
    foodPreference,
    refundableOnly,
    preferredOperators,
    missingEssentialFields,
    followUpQuestions,
    analysisSource: "deterministic",
    summary,
  };
}

const llmExtractSchema = z.object({
  pickupAddress: z.string().nullable().optional(),
  destinationAddress: z.string().nullable().optional(),
  departureDate: z.string().regex(/^202\d-\d{2}-\d{2}$/).optional(),
  departureTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  expectedArrivalTime: z.string().nullable().optional(),
  tripType: z.enum(["one_way", "round_trip"]).optional(),
  adults: z.number().int().min(0).max(20).optional(),
  children: z.number().int().min(0).max(15).optional(),
  seniors: z.number().int().min(0).max(15).optional(),
  maxBudgetInr: z.number().nullable().optional(),
  refundableOnly: z.boolean().optional(),
  accessibleOnly: z.boolean().optional(),
  preferAc: z.boolean().optional(),
});

/**
 * Hybrid Analyzer: runs deterministic multi-lingual extraction first, and enhances
 * ambiguous natural-language queries with Gemini/OpenAI JSON extraction when configured.
 * Strictly extracts parameters only — NEVER generates schedules, availability, or fares.
 */
export async function analyzeTripRequestHybrid(prompt: string): Promise<AnalyzedTravelRequirements> {
  const base = analyzeNaturalLanguageTripRequest(prompt);
  // Only spend an LLM call if API key is present and prompt is complex or missing fields
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!geminiKey && !openaiKey) return base;

  const today = new Date().toISOString().slice(0, 10);
  const sysPrompt = `Extract travel search parameters from the user's message (English, Hindi, Gujarati, or Hinglish). Today is ${today}. Return ONLY valid JSON matching:
{"pickupAddress": string|null, "destinationAddress": string|null, "departureDate": "YYYY-MM-DD", "departureTime": "HH:MM", "expectedArrivalTime": "HH:MM"|null, "tripType": "one_way"|"round_trip", "adults": number, "children": number, "seniors": number, "maxBudgetInr": number|null, "refundableOnly": boolean, "accessibleOnly": boolean, "preferAc": boolean}
Never invent locations that are not implied by the user.`;

  try {
    let rawJsonText = "";
    if (geminiKey) {
      const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sysPrompt }] },
            contents: [{ role: "user", parts: [{ text: prompt.slice(0, 1500) }] }],
            generationConfig: { temperature: 0.0, responseMimeType: "application/json" },
          }),
        }
      );
      if (res.ok) {
        const d = await res.json();
        rawJsonText = d?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      }
    } else if (openaiKey) {
      const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: sysPrompt },
            { role: "user", content: prompt.slice(0, 1500) },
          ],
        }),
      });
      if (res.ok) {
        const d = await res.json();
        rawJsonText = d?.choices?.[0]?.message?.content || "";
      }
    }

    if (rawJsonText) {
      const parsed = llmExtractSchema.safeParse(JSON.parse(rawJsonText));
      if (parsed.success) {
        const e = parsed.data;
        const pickupAddress = e.pickupAddress || base.pickupAddress;
        const destinationAddress = e.destinationAddress || base.destinationAddress;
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
        return {
          ...base,
          pickupAddress,
          destinationAddress,
          departureDate: e.departureDate || base.departureDate,
          departureTime: e.departureTime || base.departureTime,
          expectedArrivalTime: e.expectedArrivalTime ?? base.expectedArrivalTime,
          tripType: e.tripType || base.tripType,
          adults: e.adults ?? base.adults,
          children: e.children ?? base.children,
          seniors: e.seniors ?? base.seniors,
          maxBudgetInr: e.maxBudgetInr ?? base.maxBudgetInr,
          refundableOnly: e.refundableOnly ?? base.refundableOnly,
          accessibleOnly: e.accessibleOnly ?? base.accessibleOnly,
          preferAc: e.preferAc ?? base.preferAc,
          missingEssentialFields,
          followUpQuestions,
          analysisSource: "hybrid-llm",
        };
      }
    }
  } catch {
    // Gracefully keep deterministic extraction on LLM/network failure
  }

  return base;
}
