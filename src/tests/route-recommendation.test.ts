import { afterEach, describe, expect, it, vi } from "vitest";
import { modelRouteChoice } from "@/lib/booking/route-model";
import { signRecommendation, readRecommendation } from "@/lib/booking/recommendation-token";
import { eligibleOptions, routeFacts, rulesPick } from "@/lib/routing/route-recommendation";
import { POST as recommend } from "@/app/api/journeys/recommendation/route";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const { currentUser, getSettings, aggregate, create } = vi.hoisted(() => ({
  currentUser: vi.fn(), getSettings: vi.fn(), aggregate: vi.fn(), create: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  getAuthSecretRaw: () => "planner-test-secret", getCurrentUser: currentUser, hasPermission: () => true,
}));
vi.mock("@/lib/settings", () => ({ getAppSettings: getSettings }));
vi.mock("@/lib/prisma", () => ({ prisma: { aiUsageLog: { aggregate, create } } }));
vi.mock("@/lib/rate-limit", () => ({ getClientIp: () => "local", checkRateLimit: () => ({ allowed: true }) }));

const journeys = [
  { totalFareInr: 900, totalDurationMin: 540, transfersCount: 0, walkingDistanceKm: 0 },
  { totalFareInr: 2200, totalDurationMin: 300, transfersCount: 1, walkingDistanceKm: 0.2 },
  { totalFareInr: 3300, totalDurationMin: 680, transfersCount: 2, walkingDistanceKm: 0.4 },
].map(j => ({
  ...j, originLabel: "Private apartment", destinationLabel: "Private destination",
  priceVerificationStatus: "demo_estimate", segments: [{ fromLat: 23.02, fromLng: 72.59 }],
}) as CompleteJourneyOption);
const options = journeys.map(routeFacts);
const ask = (token: string, priority = "balanced") => recommend(new Request("https://test.local/recommendation", {
  method: "POST", body: JSON.stringify({ token, priority }),
}));
const providerResponse = (text: string) => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text }] } }],
  usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 12 },
}));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

describe("recommendations based only on signed planner options", () => {
  it("never sends addresses, coordinates or operator copy through the snapshot", () => {
    const token = signRecommendation(journeys)!;
    const snapshot = Buffer.from(token.split(".")[0], "base64url").toString("utf8");
    expect(snapshot).not.toMatch(/Private|23.02|72.59/);
    expect(readRecommendation(token)).toEqual(options);
    expect(readRecommendation(token, Date.now() + 31 * 60_000)).toBeNull();
    expect(readRecommendation(token.replace(/^./, token[0] === "a" ? "b" : "a"))).toBeNull();
  });

  it("holds explicit priorities exactly and excludes an option that is worse on every dimension", () => {
    expect(eligibleOptions(options, "balanced")).toEqual([0, 1]);
    expect(rulesPick(options, "lowest_cost")).toBe(0);
    expect(rulesPick(options, "fastest")).toBe(1);
    expect(rulesPick(options, "fewest_transfers")).toBe(0);
    expect(rulesPick(options, "least_walking")).toBe(0);
  });

  it("accepts only an eligible option number, dropping unsupported claims and unavailable options", async () => {
    const http = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(providerResponse('{"option": 1}'))
      .mockResolvedValueOnce(providerResponse('{"option": 9}'))
      .mockResolvedValueOnce(providerResponse('{"option": 1, "status": "tickets confirmed"}'))
      .mockRejectedValueOnce(new Error("provider offline"));
    const data = { options, eligible: [0, 1], provider: "gemini" as const, model: "gemini-2.5-flash", key: "test-key" };
    expect(await modelRouteChoice(data, http)).toMatchObject({ index: 1, promptTokens: 40 });
    expect(await modelRouteChoice(data, http)).toMatchObject({ index: null });
    expect(await modelRouteChoice(data, http)).toMatchObject({ index: null });
    expect(await modelRouteChoice(data, http)).toBeNull();
    expect(http.mock.calls[0][0]).not.toContain("test-key");
    expect(http.mock.calls[0][1]?.headers).toMatchObject({ "x-goog-api-key": "test-key" });
    expect(String(http.mock.calls[0][1]?.body)).not.toMatch(/Private|23.02|72.59/);
  });

  it("also accepts a constrained JSON response from the configured OpenAI adapter", async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '{"option":0}' } }],
      usage: { prompt_tokens: 46, completion_tokens: 7 },
    })));
    const reply = await modelRouteChoice({ options, eligible: [0, 1], provider: "openai", model: "gpt-4o-mini", key: "mock" }, http);
    expect(reply).toEqual({ index: 0, promptTokens: 46, completionTokens: 7 });
    expect(http.mock.calls[0][0]).toBe("https://api.openai.com/v1/chat/completions");
  });

  it("keeps normal comparison working without model access", async () => {
    const token = signRecommendation(journeys)!;
    vi.stubEnv("PLANNER_MODEL_ENABLED", "false");
    expect(await (await ask(token, "fastest")).json()).toEqual({ index: 1, source: "rules" });
    expect((await ask("malformed")).status).toBe(409);
    vi.stubEnv("PLANNER_MODEL_ENABLED", "true");
    currentUser.mockResolvedValue(null);
    expect(await (await ask(token)).json()).toMatchObject({ source: "rules" });
    expect(getSettings).not.toHaveBeenCalled();
  });

  it("uses the rules-based pick when AI is enabled but no provider key is configured", async () => {
    const token = signRecommendation(journeys)!;
    vi.stubEnv("PLANNER_MODEL_ENABLED", "true");
    vi.stubEnv("GEMINI_API_KEY", "");
    currentUser.mockResolvedValue({ id: "test-user", role: "employee" });
    getSettings.mockResolvedValue({
      ai_config: { provider: "gemini", model: "gemini-2.5-flash", monthlyTokenLimitPerUser: 4000, usdToInrRate: 85 },
      enabled_modules: { ai: true },
    });
    const model = vi.fn();
    vi.stubGlobal("fetch", model);

    expect(await (await ask(token)).json()).toMatchObject({ source: "rules" });
    expect(aggregate).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });

  it("uses the opted-in provider for authorized balanced comparisons and records only usage metadata", async () => {
    const token = signRecommendation(journeys)!;
    vi.stubEnv("PLANNER_MODEL_ENABLED", "true");
    vi.stubEnv("GEMINI_API_KEY", "mock");
    currentUser.mockResolvedValue({ id: "test-user", role: "employee" });
    getSettings.mockResolvedValue({
      ai_config: { provider: "gemini", model: "gemini-2.5-flash", monthlyTokenLimitPerUser: 4000, usdToInrRate: 85 },
      enabled_modules: { ai: true },
    });
    aggregate.mockResolvedValueOnce({ _sum: { promptTokens: 0, completionTokens: 0 } })
      .mockResolvedValueOnce({ _sum: { promptTokens: 4000, completionTokens: 50 } });
    const model = vi.fn().mockResolvedValue(providerResponse('{"option":1}'));
    vi.stubGlobal("fetch", model);
    expect(await (await ask(token)).json()).toEqual({ index: 1, source: "ai" });
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "test-user", promptTokens: 40 }) });
    expect(JSON.stringify(create.mock.calls)).not.toContain("Private");
    expect(await (await ask(token)).json()).toMatchObject({ source: "rules" });
    expect(model).toHaveBeenCalledTimes(1);
  });
});
