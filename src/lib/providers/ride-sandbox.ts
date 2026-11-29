import { z } from "zod";

export const rideTrialInput = z.object({
  provider: z.enum(["uber", "ola"]),
  timing: z.enum(["now", "later"]),
}).strict();
type Provider = z.infer<typeof rideTrialInput>["provider"];
type Input = z.infer<typeof rideTrialInput>;
type Env = Readonly<Record<string, string | undefined>>;
type Quote = { name: string; price: string; scheduling: "scheduled" | "reserve" | "ride_later" | null };
type Result =
  | { status: "missing_credentials"; quotes: [] }
  | { status: "sandbox"; quotes: Quote[] }
  | { status: "provider_error"; quotes: []; reason: "access" | "limit" | "unavailable" };

const uberAuth = "https://auth.uber.com/oauth/v2/token";
const uberSandbox = "https://sandbox-api.uber.com/v1/guests/trips/estimates";
const olaSandbox = "https://devapi-stg.olacabs-dev.in/mock/v1/products";

const read = (env: Env, key: string) => env[key]?.trim() || "";
const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const label = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 90) : "";
const amount = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

class ProviderStatusError extends Error {
  constructor(readonly status: number) { super("Provider request failed"); }
}
async function providerJson(http: typeof fetch, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await http(url, {
    ...init, signal: AbortSignal.timeout(6500), redirect: "error", cache: "no-store",
  });
  if (!res.ok) throw new ProviderStatusError(res.status);
  return object(await res.json());
}

type Token = { value: string; expiresAt: number };
let tokenCache: { id: string; token: Promise<Token> } | undefined;
async function uberToken(env: Env, http: typeof fetch): Promise<string> {
  const id = read(env, "UBER_GUEST_SANDBOX_CLIENT_ID");
  if (tokenCache?.id === id) {
    const token = await tokenCache.token;
    if (token.expiresAt - 60_000 > Date.now()) return token.value;
  }
  const token = providerJson(http, uberAuth, {
    method: "POST",
    body: new URLSearchParams({
      client_id: id,
      client_secret: read(env, "UBER_GUEST_SANDBOX_CLIENT_SECRET"),
      grant_type: "client_credentials",
      scope: "guests.trips",
    }),
  }).then((body) => {
    const expiresIn = amount(body.expires_in);
    if (typeof body.access_token !== "string" || !body.access_token.trim() || !expiresIn) {
      throw new Error("Invalid token response");
    }
    return { value: body.access_token, expiresAt: Date.now() + expiresIn * 1000 };
  });
  tokenCache = { id, token };
  try {
    return (await token).value;
  } catch (err) {
    if (tokenCache?.token === token) tokenCache = undefined;
    throw err;
  }
}

export function rideSandboxStatus(env: Env = process.env) {
  const uber = ["UBER_GUEST_SANDBOX_CLIENT_ID", "UBER_GUEST_SANDBOX_CLIENT_SECRET",
    "UBER_GUEST_SANDBOX_ORG_UUID", "UBER_GUEST_SANDBOX_RUN_ID"].every((key) => read(env, key));
  return {
    uber: uber ? "ready" : "missing_credentials",
    ola: read(env, "OLA_SANDBOX_APP_TOKEN") ? "ready" : "missing_credentials",
    rapido: "app_only",
  } as const;
}

function uberQuotes(body: Record<string, unknown>, timing: Input["timing"]): Quote[] {
  if (!Array.isArray(body.product_estimates) || body.fares_unavailable === true) {
    throw new Error("Uber fares unavailable");
  }
  return list(body.product_estimates).flatMap((entry) => {
    const row = object(entry);
    const product = object(row.product);
    const info = object(row.estimate_info);
    const price = label(object(info.fare).display) || label(object(info.estimate).display);
    const name = label(product.display_name);
    const blocked = object(object(row.fulfillment_indicators).request_blocker).block_type === "BLOCK";
    const type = product.advance_booking_type;
    if (!name || !price || blocked || info.no_cars_available === true ||
        (timing === "later" && (product.scheduling_enabled !== true ||
          (type !== "RESERVE" && type !== "SCHEDULED")))) return [];
    return [{ name, price, scheduling: timing === "now" ? null : type === "RESERVE" ? "reserve" : "scheduled" } satisfies Quote];
  }).slice(0, 12);
}

function olaQuotes(body: Record<string, unknown>, timing: Input["timing"]): Quote[] {
  if (!Array.isArray(body.categories) || !Array.isArray(body.ride_estimate) || body.status === "FAILURE") {
    throw new Error("Ola fares unavailable");
  }
  const categories = new Map(list(body.categories).map((category) => {
    const row = object(category);
    return [row.id, row] as const;
  }));
  return list(body.ride_estimate).flatMap((entry) => {
    const estimate = object(entry);
    const category = categories.get(estimate.category);
    if (!category || (timing === "now" && (category.eta === -1 || category.eta === "-1"))) return [];
    const later = category.ride_later_enabled === true || category.ride_later_enabled === "true";
    if (timing === "later" && !later) return [];
    const name = label(category.display_name);
    const min = amount(estimate.amount_min);
    const max = amount(estimate.amount_max);
    if (!name || min === null || max === null || max < min ||
        typeof category.currency !== "string" || !/^[A-Z]{3}$/.test(category.currency)) return [];
    const fmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: category.currency });
    return [{
      name, price: min === max ? fmt.format(min) : `${fmt.format(min)} to ${fmt.format(max)}`,
      scheduling: timing === "later" ? "ride_later" : null,
    } satisfies Quote];
  }).slice(0, 12);
}

export async function checkRideSandbox(
  { provider, timing }: { provider: Provider; timing: Input["timing"] },
  env: Env = process.env, http: typeof fetch = fetch,
): Promise<Result> {
  if (rideSandboxStatus(env)[provider] !== "ready") return { status: "missing_credentials", quotes: [] };
  try {
    if (provider === "uber") {
      const token = await uberToken(env, http);
      const body = await providerJson(http, uberSandbox, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "x-uber-organizationuuid": read(env, "UBER_GUEST_SANDBOX_ORG_UUID"),
          "x-uber-sandbox-runuuid": read(env, "UBER_GUEST_SANDBOX_RUN_ID"),
        },
        body: JSON.stringify({
          pickup: { latitude: 37.766192, longitude: -122.400745 },
          dropoff: { latitude: 37.752030, longitude: -122.422065 },
          ...(timing === "later" ? { scheduling: { pickup_time: Date.now() + 24 * 60 * 60 * 1000 } } : {}),
        }),
      });
      return { status: "sandbox", quotes: uberQuotes(body, timing) };
    }
    const query = new URLSearchParams({
      pickup_lat: "12.9502", pickup_lng: "77.6417",
      drop_lat: "12.9560643", drop_lng: "77.6514801",
      pickup_mode: timing, service_type: "p2p",
    });
    const body = await providerJson(http, `${olaSandbox}?${query}`, {
      method: "GET", headers: { "X-APP-TOKEN": read(env, "OLA_SANDBOX_APP_TOKEN") },
    });
    return { status: "sandbox", quotes: olaQuotes(body, timing) };
  } catch (err) {
    const status = err instanceof ProviderStatusError ? err.status : 0;
    if (provider === "uber" && status === 401) tokenCache = undefined;
    return {
      status: "provider_error", quotes: [],
      reason: status === 401 || status === 403 ? "access" : status === 429 ? "limit" : "unavailable",
    };
  }
}
