import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/journeys/duffel-offers/route";

afterEach(() => vi.unstubAllGlobals());

function request(body: Record<string, unknown>, ip: string) {
  return new Request("http://localhost/api/journeys/duffel-offers", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

describe("Duffel flight search route", () => {
  it("resolves airport codes locally and sends no exact address to Duffel", async () => {
    vi.stubEnv("DUFFEL_API_KEY", "duffel_live_example123");
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.data.slices).toEqual([{ origin: "AMD", destination: "BOM", departure_date: "2099-12-01" }]);
      expect(JSON.stringify(body)).not.toContain("Home, Mehsana");
      return { ok: true, status: 200, json: async () => ({ data: { live_mode: true, offers: [] } }) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request({ origin: "Home, Mehsana, Gujarat", destination: "Mumbai Airport (BOM)", travelDate: "2099-12-01", adults: 1 }, "198.51.100.81"));
    const body = await response.json();
    expect(body.market).toMatchObject({ origin: "AMD", destination: "BOM" });
    expect(body.status).toBe("checked");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never guesses which Mumbai airport or terminal to query", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const base = { origin: "Mehsana", travelDate: "2099-12-01", adults: 1 };
    for (const destination of ["Mumbai Airport", "Mumbai Airport T1", "BOM/NMI"]) {
      const response = await POST(request({ ...base, destination }, "198.51.100.84"));
      expect(await response.json()).toMatchObject({ status: "not_supported", reason: "airport", offers: [] });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not return offers when the INR trip budget or accessibility cannot be verified", async () => {
    vi.stubEnv("DUFFEL_API_KEY", "duffel_live_example123");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const base = { origin: "Mehsana", destination: "Mumbai", travelDate: "2099-12-01", adults: 1 };

    const budget = await POST(request({ ...base, budgetInr: 6000 }, "198.51.100.82"));
    expect(await budget.json()).toMatchObject({ status: "not_supported", reason: "budget", offers: [] });
    const accessibility = await POST(request({ ...base, accessibleOnly: true }, "198.51.100.83"));
    expect(await accessibility.json()).toMatchObject({ status: "not_supported", reason: "accessibility", offers: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
