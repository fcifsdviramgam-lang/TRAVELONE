import { TRAVELONE_AI_TOOLS, executeReadOnlyAiTool } from "@/lib/ai/tools";

export interface OpenAiToolSpec {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/**
 * Exports strict OpenAI-compatible function-calling schemas for the read-only
 * TravelOne discovery & analysis tools (never exposes direct payment/booking tools to LLM).
 */
export function buildSafeLlmToolSpecs(): OpenAiToolSpec[] {
  const safeNames = [
    "analyzeTravelRequirements",
    "searchFlights",
    "searchTrains",
    "searchBuses",
    "searchTaxis",
    "searchMetroRoutes",
    "calculateDoorToDoorRoute",
    "compareJourneyOptions",
    "searchAlternativeTransport",
  ];

  const routeParams = {
    type: "object",
    properties: {
      origin: { type: "string", description: "Pickup city, station, airport, or address" },
      destination: { type: "string", description: "Destination city, station, airport, or address" },
      travelDate: { type: "string", description: "YYYY-MM-DD" },
      departureTime: { type: "string", description: "HH:MM in IST" },
      adults: { type: "integer", minimum: 0, maximum: 20 },
      children: { type: "integer", minimum: 0, maximum: 15 },
      seniors: { type: "integer", minimum: 0, maximum: 15 },
      budgetInr: { type: "number", minimum: 0 },
      luggage: { type: "string", enum: ["light", "medium", "heavy"] },
    },
    required: ["origin", "destination", "travelDate"],
  };

  return safeNames
    .filter((name) => Boolean(TRAVELONE_AI_TOOLS[name]))
    .map((name) => ({
      type: "function",
      function: {
        name,
        description: TRAVELONE_AI_TOOLS[name].description,
        parameters:
          name === "analyzeTravelRequirements"
            ? {
                type: "object",
                properties: { prompt: { type: "string" } },
                required: ["prompt"],
              }
            : routeParams,
      },
    }));
}

export interface ToolCallingReply {
  assistantMessage: string;
  toolsInvoked: string[];
  toolOutputs: Record<string, unknown>;
  provider: string;
}

/**
 * Executes a real structured function-calling turn with OpenAI (when OPENAI_API_KEY is set),
 * validating every tool argument via Zod on the backend and blocking sensitive tools.
 */
export async function runStructuredToolCallingTurn(
  userMessage: string,
  systemContext: string
): Promise<ToolCallingReply | null> {
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!openaiKey) return null;

  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const tools = buildSafeLlmToolSpecs();

  try {
    const firstRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${openaiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        tools,
        tool_choice: "auto",
        messages: [
          {
            role: "system",
            content:
              `You are TravelOne AI. Use the provided backend tools for route search and analysis. Never fabricate fares, seat availability, or PNRs. Always ask for explicit user approval before any booking or payment.
${systemContext}`,
          },
          { role: "user", content: userMessage },
        ],
      }),
    });

    if (!firstRes.ok) return null;
    const firstData = await firstRes.json();
    const msg = firstData?.choices?.[0]?.message;
    const calls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];

    if (calls.length === 0) {
      return {
        assistantMessage: String(msg?.content || ""),
        toolsInvoked: [],
        toolOutputs: {},
        provider: `openai:${model}`,
      };
    }

    const toolsInvoked: string[] = [];
    const toolOutputs: Record<string, unknown> = {};
    const toolMessages: { role: "tool"; tool_call_id: string; content: string }[] = [];

    for (const call of calls.slice(0, 3)) {
      const fnName = String(call?.function?.name || "");
      let parsedArgs: unknown = {};
      try {
        parsedArgs = JSON.parse(String(call?.function?.arguments || "{}"));
      } catch {
        parsedArgs = {};
      }
      const exec = executeReadOnlyAiTool(fnName, parsedArgs);
      toolsInvoked.push(fnName);
      toolOutputs[fnName] = exec.ok ? exec.data : { error: exec.error };
      toolMessages.push({
        role: "tool",
        tool_call_id: String(call.id),
        content: JSON.stringify(toolOutputs[fnName]).slice(0, 6000),
      });
    }

    const secondRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${openaiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "Summarize the verified tool results clearly in INR (₹) and IST. State transparently that Sandbox fares are estimates unless marked Partner Verified, and ask for explicit user approval before booking.",
          },
          { role: "user", content: userMessage },
          msg,
          ...toolMessages,
        ],
      }),
    });

    if (!secondRes.ok) {
      return {
        assistantMessage: "Retrieved verified multi-modal routes via TravelOne backend tools.",
        toolsInvoked,
        toolOutputs,
        provider: `openai:${model}`,
      };
    }

    const secondData = await secondRes.json();
    return {
      assistantMessage: String(secondData?.choices?.[0]?.message?.content || ""),
      toolsInvoked,
      toolOutputs,
      provider: `openai:${model}`,
    };
  } catch {
    return null;
  }
}
