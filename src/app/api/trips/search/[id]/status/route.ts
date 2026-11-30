import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { getMergedProviderCatalog } from "@/lib/providers/registry";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const reqRecord = await prisma.tripRequest.findUnique({ where: { id } });
  if (!reqRecord) {
    return NextResponse.json({ error: "Search request not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && reqRecord.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const options = Array.isArray(reqRecord.optionsJson) ? reqRecord.optionsJson : [];
  const providers = await getMergedProviderCatalog();
  const liveProviders = providers.filter((p) => p.runtimeStatus === "live").map((p) => p.displayName);
  const configuredProviders = providers.filter((p) => p.runtimeStatus === "configured").map((p) => p.displayName);
  const unconfiguredProviders = providers
    .filter((p) => p.runtimeStatus === "unconfigured")
    .map((p) => p.displayName);

  const isComplete = reqRecord.lifecycleState !== "SEARCH_IN_PROGRESS";

  return NextResponse.json({
    searchId: reqRecord.id,
    requestCode: reqRecord.requestCode,
    lifecycleState: reqRecord.lifecycleState,
    completed: isComplete,
    optionCount: options.length,
    stages: [
      {
        stage: "requirement_analysis",
        label: "Understanding your travel requirements",
        status: "completed",
        detail: `${reqRecord.pickupAddress} → ${reqRecord.destinationAddress} (${reqRecord.departureDate})`,
      },
      {
        stage: "hub_identification",
        label: "Identifying nearby railway stations, bus terminals, and airports",
        status: "completed",
        detail: "Resolved origin and destination multimodal transit hubs.",
      },
      {
        stage: "provider_enquiry",
        label: "Checking connected transportation providers",
        status: liveProviders.length > 0 ? "completed" : "partial",
        detail:
          liveProviders.length > 0
            ? `Live checks returned for: ${liveProviders.join(", ")}. Configured but not live-verified: ${configuredProviders.join(", ") || "none"}. Unconfigured: ${unconfiguredProviders.length} provider(s).`
            : `No provider was live-verified by this search. ${configuredProviders.length} provider(s) have credentials configured, which does not prove a working live connection. Showing partner inventory and clearly labelled estimates.`,
      },
      {
        stage: "route_and_price_comparison",
        label: "Comparing current fares and calculating connecting journeys",
        status: isComplete ? "completed" : "in_progress",
        detail: `Prepared ${options.length} door-to-door itinerary option(s).`,
      },
    ],
    updatedAt: reqRecord.updatedAt.toISOString(),
  });
}
