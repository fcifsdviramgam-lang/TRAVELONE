import { estimateAiCostUsd } from "@/lib/ai";

export interface OcrStructuredResult {
  documentType: string;
  vendorName: string | null;
  date: string | null; // YYYY-MM-DD
  amountInr: number | null;
  pnr: string | null;
  origin: string | null;
  destination: string | null;
  summary: string;
  rawText: string;
}

export interface VisionOcrResponse {
  data: OcrStructuredResult | null;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  error?: string;
}

const OCR_SYSTEM_PROMPT = `You are a travel document & receipt OCR extractor for an Indian travel app.
Extract all visible text and structured fields from the provided image (ticket, boarding pass, hotel bill, cab receipt, or GST invoice).
Return ONLY valid JSON with this exact schema (no extra markdown outside JSON):
{
  "documentType": "Ticket | Boarding Pass | Hotel Voucher | Cab Receipt | Food Bill | Invoice | Other",
  "vendorName": "Airline, IRCTC, Hotel, Uber, Ola, Rapido, or merchant name (or null)",
  "date": "YYYY-MM-DD (or null if unclear)",
  "amountInr": 1250.50,
  "pnr": "PNR or Booking ID (or null)",
  "origin": "Departure city/station (or null)",
  "destination": "Arrival city/station (or null)",
  "summary": "One concise sentence describing this document",
  "rawText": "Full transcribed text from the image"
}
If a numeric amount is not found, set amountInr to null. Never invent values not visible in the image.`;

export function parseOcrJson(text: string): OcrStructuredResult | null {
  try {
    const cleaned = text
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1) return null;
    const obj = JSON.parse(cleaned.slice(start, end + 1));
    return {
      documentType: String(obj.documentType || "Other"),
      vendorName: obj.vendorName ? String(obj.vendorName) : null,
      date:
        typeof obj.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(obj.date)
          ? obj.date
          : null,
      amountInr:
        obj.amountInr !== null &&
        obj.amountInr !== undefined &&
        Number.isFinite(Number(obj.amountInr))
          ? Number(obj.amountInr)
          : null,
      pnr: obj.pnr ? String(obj.pnr) : null,
      origin: obj.origin ? String(obj.origin) : null,
      destination: obj.destination ? String(obj.destination) : null,
      summary: String(obj.summary || "Scanned image document"),
      rawText: String(obj.rawText || ""),
    };
  } catch {
    return null;
  }
}

export function isSupportedImageMime(mimeType: string, fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    ["image/png", "image/jpeg", "image/webp"].includes(mimeType) ||
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".webp")
  );
}

export async function runVisionOcr(params: {
  buffer: Buffer;
  mimeType: string;
  providerOverride?: "gemini" | "openai";
  modelOverride?: string;
}): Promise<VisionOcrResponse> {
  const provider = (
    params.providerOverride ||
    process.env.AI_PROVIDER ||
    "gemini"
  ).toLowerCase();
  const base64 = params.buffer.toString("base64");
  const safeMime =
    params.mimeType && params.mimeType.startsWith("image/")
      ? params.mimeType
      : "image/jpeg";

  // 1. Gemini Vision OCR
  if (provider === "gemini" && process.env.GEMINI_API_KEY) {
    const model = params.modelOverride || process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: OCR_SYSTEM_PROMPT },
              { inline_data: { mime_type: safeMime, data: base64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1 },
      }),
    });

    if (res.ok) {
      const json = await res.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const promptTokens = Number(json?.usageMetadata?.promptTokenCount || 0);
      const completionTokens = Number(json?.usageMetadata?.candidatesTokenCount || 0);
      return {
        data: parseOcrJson(text),
        provider: "gemini",
        model,
        promptTokens,
        completionTokens,
        estimatedCostUsd: estimateAiCostUsd("gemini", promptTokens, completionTokens),
      };
    }
    return {
      data: null,
      provider: "gemini",
      model,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
      error: `Gemini Vision returned HTTP ${res.status}`,
    };
  }

  // 2. OpenAI Vision OCR
  if (provider === "openai" && process.env.OPENAI_API_KEY) {
    const model = params.modelOverride || process.env.OPENAI_MODEL || "gpt-4o-mini";
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: OCR_SYSTEM_PROMPT },
              {
                type: "image_url",
                image_url: { url: `data:${safeMime};base64,${base64}` },
              },
            ],
          },
        ],
      }),
    });

    if (res.ok) {
      const json = await res.json();
      const text = json?.choices?.[0]?.message?.content || "";
      const promptTokens = Number(json?.usage?.prompt_tokens || 0);
      const completionTokens = Number(json?.usage?.completion_tokens || 0);
      return {
        data: parseOcrJson(text),
        provider: "openai",
        model,
        promptTokens,
        completionTokens,
        estimatedCostUsd: estimateAiCostUsd("openai", promptTokens, completionTokens),
      };
    }
    return {
      data: null,
      provider: "openai",
      model,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
      error: `OpenAI Vision returned HTTP ${res.status}`,
    };
  }

  return {
    data: null,
    provider: "none",
    model: "none",
    promptTokens: 0,
    completionTokens: 0,
    estimatedCostUsd: 0,
    error: "Configure GEMINI_API_KEY or OPENAI_API_KEY in .env to enable AI Vision OCR.",
  };
}
