import { z } from "zod";
import type { CompleteJourneyOption } from "@/lib/providers/types";

export const prioritySchema = z.enum(["balanced", "lowest_cost", "fastest", "fewest_transfers", "least_walking"]);
export type RoutePriority = z.infer<typeof prioritySchema>;

const bounded = z.number().finite().min(0).max(100_000_000);
export const summarySchema = z.object({
  fare: bounded, minutes: bounded, transfers: bounded, walkKm: bounded,
  includesEstimates: z.boolean(),
}).strict();
export type RouteFacts = z.infer<typeof summarySchema>;

export function routeFacts(journey: CompleteJourneyOption): RouteFacts {
  return {
    fare: journey.totalFareInr, minutes: journey.totalDurationMin,
    transfers: journey.transfersCount, walkKm: journey.walkingDistanceKm,
    includesEstimates: journey.priceVerificationStatus !== "partner_verified",
  };
}
export const priorityLabels: Record<RoutePriority, string> = {
  balanced: "Best balance", lowest_cost: "Lowest listed fare", fastest: "Shortest listed time",
  fewest_transfers: "Fewest transfers", least_walking: "Least walking",
};

const keys = ["fare", "minutes", "transfers", "walkKm"] as const;
const priorityKeys = {
  lowest_cost: "fare", fastest: "minutes", fewest_transfers: "transfers", least_walking: "walkKm",
} as const;

export function eligibleOptions(options: RouteFacts[], priority: RoutePriority): number[] {
  const key = priority === "balanced" ? null : priorityKeys[priority];
  const best = key ? Math.min(...options.map(option => option[key])) : null;
  return options.flatMap((option, index) => {
    if (key && option[key] !== best) return [];
    const dominated = options.some(other =>
      keys.every(k => other[k] <= option[k]) && keys.some(k => other[k] < option[k]));
    return dominated ? [] : [index];
  });
}
export function rulesPick(options: RouteFacts[], priority: RoutePriority): number {
  const possible = eligibleOptions(options, priority);
  const mins = keys.map(k => Math.min(...options.map(o => o[k])));
  const maxes = keys.map(k => Math.max(...options.map(o => o[k])));
  const weight = [0.36, 0.36, 0.17, 0.11];
  const score = (index: number) => keys.reduce((sum, key, n) =>
    sum + weight[n] * (options[index][key] - mins[n]) / Math.max(1, maxes[n] - mins[n]), 0);
  return possible.reduce((best, index) => score(index) < score(best) ? index : best, possible[0]);
}
