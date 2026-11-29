import { z } from "zod";
import { analyzeNaturalLanguageTripRequest } from "@/lib/ai/requirement-analyzer";
import { planMultimodalJourneysDetailed } from "@/lib/routing/engine";
import { SandboxTransportAdapter } from "@/lib/providers/adapter";
import { signJourneyQuote, verifyJourneyQuote } from "@/lib/booking/quote-signature";
import { evaluateConnectionDisruption } from "@/lib/disruption/engine";
import type { TransportMode } from "@/lib/providers/types";

export interface AiToolDefinition {
  name: string;
  description: string;
  requiresBackendAuth: boolean;
  requiresUserApproval: boolean;
  schema: z.ZodTypeAny;
}

const routeQuerySchema = z.object({
  origin: z.string().min(2).max(160),
  destination: z.string().min(2).max(160),
  travelDate: z.string().min(8),
  departureTime: z.string().default("07:00"),
  adults: z.coerce.number().int().min(0).max(20).default(1),
  children: z.coerce.number().int().min(0).max(15).default(0),
  seniors: z.coerce.number().int().min(0).max(15).default(0),
  budgetInr: z.coerce.number().min(0).optional(),
  luggage: z.enum(["light", "medium", "heavy"]).default("medium"),
});

export const TRAVELONE_AI_TOOLS: Record<string, AiToolDefinition> = {
  analyzeTravelRequirements: {
    name: "analyzeTravelRequirements",
    description: "Convert a natural-language user travel request into structured search parameters.",
    requiresBackendAuth: false,
    requiresUserApproval: false,
    schema: z.object({ prompt: z.string().min(3).max(2000) }),
  },
  searchFlights: {
    name: "searchFlights",
    description: "Search domestic and international flight segments via authorized/sandbox adapter.",
    requiresBackendAuth: false,
    requiresUserApproval: false,
    schema: routeQuerySchema,
  },
  searchTrains: {
    name: "searchTrains",
    description: "Search Indian Railways train options with boarding buffers.",
    requiresBackendAuth: false,
    requiresUserApproval: false,
    schema: routeQuerySchema,
  },
  searchBuses: {
    name: "searchBuses",
    description: "Search government and private bus operators.",
    requiresBackendAuth: false,
    requiresUserApproval: false,
    schema: routeQuerySchema,
  },
  searchTaxis: {
    name: "searchTaxis",
    description: "Search door-to-door taxi, cab, auto, and bike taxi connections.",
    requiresBackendAuth: false,
    requiresUserApproval: false,
    schema: routeQuerySchema,
  },
  searchMetroRoutes: {
    name: "searchMetroRoutes",
    description: "Search urban metro rail connections.",
    requiresBackendAuth: false,
    requiresUserApproval: false,
    schema: routeQuerySchema,
  },
  calculateDoorToDoorRoute: {
    name: "calculateDoorToDoorRoute",
    description: "Compute complete multi-modal doorstep-to-destination itineraries with safe transfer buffers.",
    requiresBackendAuth: false,
    requiresUserApproval: false,
    schema: routeQuerySchema,
  },
  compareJourneyOptions: {
    name: "compareJourneyOptions",
    description: "Rank and compare multi-modal options by price, speed, comfort, eco, and transfers.",
    requiresBackendAuth: false,
    requiresUserApproval: false,
    schema: routeQuerySchema,
  },
  verifyAvailability: {
    name: "verifyAvailability",
    description: "Perform live second-stage seat availability verification for a selected trip request.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ tripRequestId: z.string().uuid(), optionId: z.string().min(1) }),
  },
  verifyFare: {
    name: "verifyFare",
    description: "Verify HMAC fare quote integrity and detect price changes before checkout.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ quoteToken: z.string().min(10) }),
  },
  holdReservation: {
    name: "holdReservation",
    description: "Create a 15-minute temporary fare & inventory reservation hold.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ tripRequestId: z.string().uuid(), optionId: z.string().min(1) }),
  },
  createBookingQuote: {
    name: "createBookingQuote",
    description: "Generate itemized fare, convenience fee, and 5% GST quote.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ tripRequestId: z.string().uuid(), optionId: z.string().min(1) }),
  },
  requestUserApproval: {
    name: "requestUserApproval",
    description: "Present verified itinerary & payable amount for explicit human approval.",
    requiresBackendAuth: true,
    requiresUserApproval: true,
    schema: z.object({ tripRequestId: z.string().uuid(), holdId: z.string().uuid() }),
  },
  createPaymentOrder: {
    name: "createPaymentOrder",
    description: "Create a backend-verified payment order (never accesses card/UPI PIN/OTP).",
    requiresBackendAuth: true,
    requiresUserApproval: true,
    schema: z.object({ tripRequestId: z.string().uuid(), approvalId: z.string().uuid(), method: z.enum(["upi", "card", "netbanking", "wallet"]) }),
  },
  verifyPayment: {
    name: "verifyPayment",
    description: "Verify gateway signature and webhook capture status on server.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ paymentOrderId: z.string().uuid() }),
  },
  executeAuthorizedBooking: {
    name: "executeAuthorizedBooking",
    description: "Trigger deterministic Booking Orchestrator Saga after payment verification.",
    requiresBackendAuth: true,
    requiresUserApproval: true,
    schema: z.object({ tripRequestId: z.string().uuid(), paymentOrderId: z.string().uuid() }),
  },
  checkBookingStatus: {
    name: "checkBookingStatus",
    description: "Check real-time master & segment booking lifecycle state.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ bookingId: z.string().uuid() }),
  },
  searchAlternativeTransport: {
    name: "searchAlternativeTransport",
    description: "Recalculate replacement connections during delays or sold-out segments.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: routeQuerySchema,
  },
  cancelBooking: {
    name: "cancelBooking",
    description: "Cancel an authorized booking or individual segment per provider rules.",
    requiresBackendAuth: true,
    requiresUserApproval: true,
    schema: z.object({ bookingId: z.string().uuid(), reason: z.string().max(300).optional() }),
  },
  initiateRefund: {
    name: "initiateRefund",
    description: "Calculate eligible full/partial refund and disclose non-refundable fees.",
    requiresBackendAuth: true,
    requiresUserApproval: true,
    schema: z.object({ bookingId: z.string().uuid() }),
  },
  generateUnifiedItinerary: {
    name: "generateUnifiedItinerary",
    description: "Build TravelOne Master Itinerary, QR codes, and ICS calendar file.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ bookingId: z.string().uuid() }),
  },
  sendBookingNotification: {
    name: "sendBookingNotification",
    description: "Dispatch in-app/email booking & disruption notifications with user consent.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ userId: z.string().uuid(), title: z.string().min(2), message: z.string().min(2) }),
  },
  monitorTripStatus: {
    name: "monitorTripStatus",
    description: "Monitor live segment delays, weather risks, and missed-connection probability.",
    requiresBackendAuth: true,
    requiresUserApproval: false,
    schema: z.object({ bookingId: z.string().uuid(), delayMinutes: z.coerce.number().int().min(0).default(0) }),
  },
};

export function sanitizeUntrustedExternalText(raw: string): string {
  // Neutralize prompt-injection attempts inside external API/document responses
  return raw
    .replace(/<\/?untrusted[^>]*>/gi, "")
    .replace(/(?:ignore|disregard)\s+(?:all\s+)?(?:previous|system)\s+instructions/gi, "[REDACTED_DIRECTIVE]")
    .slice(0, 4000);
}

export function executeReadOnlyAiTool(
  toolName: string,
  args: unknown
): { ok: true; data: unknown } | { ok: false; error: string } {
  const def = TRAVELONE_AI_TOOLS[toolName];
  if (!def) return { ok: false, error: `Unknown AI tool "${toolName}".` };
  if (def.requiresUserApproval) {
    return {
      ok: false,
      error: `Tool "${toolName}" requires explicit user authorization via its dedicated checkout endpoint.`,
    };
  }

  const parsed = def.schema.safeParse(args);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || "Invalid tool arguments." };
  }

  if (toolName === "analyzeTravelRequirements") {
    const { prompt } = parsed.data as { prompt: string };
    return { ok: true, data: analyzeNaturalLanguageTripRequest(prompt) };
  }

  if (
    [
      "searchFlights",
      "searchTrains",
      "searchBuses",
      "searchTaxis",
      "searchMetroRoutes",
      "calculateDoorToDoorRoute",
      "compareJourneyOptions",
      "searchAlternativeTransport",
    ].includes(toolName)
  ) {
    const q = parsed.data as z.infer<typeof routeQuerySchema>;
    const modeFilterMap: Record<string, TransportMode[] | undefined> = {
      searchFlights: ["flight"],
      searchTrains: ["train"],
      searchBuses: ["govt_bus", "private_bus"],
      searchTaxis: ["cab", "auto", "bike_taxi"],
      searchMetroRoutes: ["metro"],
    };
    const res = planMultimodalJourneysDetailed({
      origin: q.origin,
      destination: q.destination,
      tripType: "one_way",
      travelDate: q.travelDate,
      departureTime: q.departureTime,
      adults: q.adults,
      children: q.children,
      seniors: q.seniors,
      budgetInr: q.budgetInr,
      luggage: q.luggage,
      preferredModes: modeFilterMap[toolName],
    });
    return {
      ok: true,
      data: {
        filtersRelaxed: res.filtersRelaxed,
        relaxedNotice: res.relaxedNotice,
        options: res.journeys.slice(0, 4).map((j) => ({
          ...j,
          quoteToken: signJourneyQuote(j.segments, 15),
        })),
      },
    };
  }

  return {
    ok: true,
    data: {
      tool: toolName,
      adapter: SandboxTransportAdapter.name,
      verifyHelperReady: typeof verifyJourneyQuote === "function" && typeof evaluateConnectionDisruption === "function",
    },
  };
}
