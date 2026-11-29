import { z } from "zod";
import type { RouteFacts } from "@/lib/routing/route-recommendation";

const replySchema = z.object({ option: z.number().int() }).strict();
const count = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 10_000_000 ? v : 0;

export async function modelRouteChoice(params: {
  options: RouteFacts[]; eligible: number[];
  provider: "gemini" | "openai"; model: string; key: string;
}, request: typeof fetch = fetch): Promise<{ index: number | null; promptTokens: number; completionTokens: number } | null> {
  const { options, eligible, provider, model, key } = params;
  if (!/^[A-Za-z0-9._:-]{1,100}$/.test(model)) return null;
  const system = "Choose one numbered journey option for a traveler seeking balanced cost, time, transfers and walking. Pick only an eligible option from the supplied facts. Estimated fares are not confirmed. Return only JSON with a single integer field called option. Do not create a route, price, timetable or availability claim.";
  const facts = JSON.stringify({ eligible, options: options.map((item, option) => ({ option, ...item })) });
  const gemini = provider === "gemini";
  const target = gemini ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    : "https://api.openai.com/v1/chat/completions";
  const body = gemini ? {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ parts: [{ text: facts }] }],
    generationConfig: {
      responseMimeType: "application/json", maxOutputTokens: 500,
      ...(model.startsWith("gemini-2.5-flash") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  } : {
    model, response_format: { type: "json_object" }, max_completion_tokens: 500,
    messages: [{ role: "system", content: system }, { role: "user", content: facts }],
  };
  try {
    const r = await request(target, { method: "POST", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(4500), body: JSON.stringify(body),
      headers: gemini ? { "Content-Type": "application/json", "x-goog-api-key": key }
        : { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    });
    if (!r.ok) return null;
    const data = await r.json();
    const usage = gemini ? data.usageMetadata : data.usage;
    const promptTokens = count(gemini ? usage?.promptTokenCount : usage?.prompt_tokens);
    const completionTokens = gemini
      ? count(usage?.candidatesTokenCount) + count(usage?.thoughtsTokenCount) : count(usage?.completion_tokens);
    const text = gemini ? data.candidates?.[0]?.content?.parts?.find((p: { thought?: boolean }) => !p.thought)?.text
      : data.choices?.[0]?.message?.content;
    let index: number | null = null;
    if (typeof text === "string" && text.length <= 150) {
      try {
        const parsed = replySchema.safeParse(JSON.parse(text));
        if (parsed.success && eligible.includes(parsed.data.option)) index = parsed.data.option;
      } catch { /* Use the rules-based pick. */ }
    }
    return { index, promptTokens, completionTokens };
  } catch {
    return null;
  }
}
