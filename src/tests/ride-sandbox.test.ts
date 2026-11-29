import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkRideSandbox, rideSandboxStatus, rideTrialInput } from "@/lib/providers/ride-sandbox";
import { GET, POST } from "@/app/api/admin/providers/ride-sandbox/route";

const { mockAuth, mockRate } = vi.hoisted(() => ({
  mockAuth: vi.fn(), mockRate: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: mockAuth,
  hasPermission: (role: string, perm: string) =>
    perm === "settings:manage" && ["administrator", "super_admin"].includes(role),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockRate }));

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const makeRequest = (body: unknown) => new Request("https://travelone.test/api/admin/providers/ride-sandbox", {
  method: "POST", body: JSON.stringify(body),
});
const uberEnv = {
  UBER_GUEST_SANDBOX_CLIENT_ID: "mock-uber-client",
  UBER_GUEST_SANDBOX_CLIENT_SECRET: "mock-client-secret",
  UBER_GUEST_SANDBOX_ORG_UUID: "mock-test-org",
  UBER_GUEST_SANDBOX_RUN_ID: "mock-test-run",
};
const product = (name: string, type: string, block = false) => ({
  product: { display_name: name, advance_booking_type: type, scheduling_enabled: true },
  estimate_info: { fare: { display: "$15.50", fare_id: "must-not-leak" } },
  fulfillment_indicators: { request_blocker: { block_type: block ? "BLOCK" : "NONE" } },
});

describe("credential-gated, read-only ride provider checks", () => {
  it("makes no call without credentials and does not invent a Rapido API", async () => {
    const http = vi.fn<typeof fetch>();
    expect(rideSandboxStatus({})).toEqual({
      uber: "missing_credentials", ola: "missing_credentials", rapido: "app_only",
    });
    expect(rideTrialInput.safeParse({ provider: "rapido", timing: "now" }).success).toBe(false);
    expect(rideTrialInput.safeParse({ provider: "uber", timing: "now", pickup: "traveler" }).success).toBe(false);
    await expect(checkRideSandbox({ provider: "uber", timing: "later" }, {}, http))
      .resolves.toEqual({ status: "missing_credentials", quotes: [] });
    expect(http).not.toHaveBeenCalled();
  });

  it("uses Uber OAuth and the sandbox estimates endpoint, and only returns eligible quotes", async () => {
    const http = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ access_token: "test-token", expires_in: 3600 }))
      .mockResolvedValueOnce(json({ product_estimates: [
        product("UberX Reserve", "RESERVE"), product("Blocked", "RESERVE", true), product("Flexible", "FLEXIBLE"),
        { ...product("No cars", "SCHEDULED"), estimate_info: { no_cars_available: true, fare: { display: "$20" } } },
      ] }))
      .mockResolvedValueOnce(json({ product_estimates: [] }));
    await expect(checkRideSandbox({ provider: "uber", timing: "later" }, uberEnv, http))
      .resolves.toEqual({ status: "sandbox", quotes: [{ name: "UberX Reserve", price: "$15.50", scheduling: "reserve" }] });
    expect(http.mock.calls[0][0]).toBe("https://auth.uber.com/oauth/v2/token");
    expect((http.mock.calls[0][1]?.body as URLSearchParams).get("scope")).toBe("guests.trips");
    const [url, request] = http.mock.calls[1];
    expect(url).toBe("https://sandbox-api.uber.com/v1/guests/trips/estimates");
    expect(request).toMatchObject({
      method: "POST", redirect: "error", cache: "no-store", headers: {
        Authorization: "Bearer test-token", "x-uber-sandbox-runuuid": "mock-test-run",
        "x-uber-organizationuuid": "mock-test-org",
      },
    });
    const body = JSON.parse(String(request?.body));
    expect(body.pickup).toEqual({ latitude: 37.766192, longitude: -122.400745 });
    expect(body.scheduling.pickup_time).toBeGreaterThan(Date.now());
    expect(body).not.toHaveProperty("guest");
    await expect(checkRideSandbox({ provider: "uber", timing: "now" }, uberEnv, http))
      .resolves.toEqual({ status: "sandbox", quotes: [] });
    expect(http).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(http.mock.calls[2][1]?.body))).not.toHaveProperty("scheduling");
  });

  it("uses only Ola's mock products endpoint, maps fare ranges and Ride Later eligibility", async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(json({
      categories: [
        { id: "mini", display_name: "Mini", currency: "INR", ride_later_enabled: "true", eta: -1 },
        { id: "auto", display_name: "Auto", currency: "INR", ride_later_enabled: "false", eta: 4 },
      ],
      ride_estimate: [
        { category: "mini", amount_min: 200, amount_max: 250 },
        { category: "auto", amount_min: 100, amount_max: 150 },
      ],
    }));
    const r = await checkRideSandbox({ provider: "ola", timing: "later" }, { OLA_SANDBOX_APP_TOKEN: "mock-ola" }, http);
    expect(r).toEqual({ status: "sandbox", quotes: [
      { name: "Mini", price: "₹200.00 to ₹250.00", scheduling: "ride_later" },
    ] });
    const [url, request] = http.mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.origin + parsed.pathname).toBe("https://devapi-stg.olacabs-dev.in/mock/v1/products");
    expect(parsed.searchParams.get("pickup_mode")).toBe("later");
    expect(parsed.searchParams.get("pickup_lat")).toBe("12.9502");
    expect(request).toMatchObject({ method: "GET", headers: { "X-APP-TOKEN": "mock-ola" } });
    expect(parsed.search).not.toContain("mock-ola");
  });

  it("does not pass upstream errors or pretend a failed request is an empty result", async () => {
    const env = { OLA_SANDBOX_APP_TOKEN: "mock-ola" };
    const input = { provider: "ola", timing: "now" } as const;
    const http = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ raw: "private" }, 403))
      .mockResolvedValueOnce(json({ message: "unrecognized response" }))
      .mockResolvedValueOnce(json({}, 429));
    for (const reason of ["access", "unavailable", "limit"]) {
      await expect(checkRideSandbox(input, env, http)).resolves.toEqual({
        status: "provider_error", reason, quotes: [],
      });
    }
  });
});

describe("admin ride sandbox route", () => {
  beforeEach(() => {
    mockAuth.mockReset();
    mockRate.mockReset().mockReturnValue({ allowed: true });
  });

  it("rejects anonymous and non-admin reads and requests", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await POST(makeRequest({}))).status).toBe(401);
    mockAuth.mockResolvedValue({ role: "traveler", id: "user" });
    expect((await GET()).status).toBe(403);
    expect((await POST(makeRequest({}))).status).toBe(403);
    expect(mockRate).not.toHaveBeenCalled();
  });

  it("returns only setup states and validates and rate-limits admin requests", async () => {
    mockAuth.mockResolvedValue({ role: "administrator", id: "admin" });
    const result = await GET();
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await result.json()).toMatchObject({ rapido: "app_only" });
    expect((await POST(makeRequest({ provider: "ola", timing: "later", amount: 1 }))).status).toBe(400);
    mockRate.mockReturnValue({ allowed: false, retryAfterSec: 21 });
    const limited = await POST(makeRequest({ provider: "ola", timing: "later" }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("21");
  });
});
