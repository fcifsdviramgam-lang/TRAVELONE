import { z } from "zod";
import { TRANSPORT_MODES, type CompleteJourneyOption, type TransportMode } from "@/lib/providers/types";
import { formatProposedPickupIST } from "@/lib/providers/ride-handoff";

export const CHECKLIST_KEY = "travelone_saved_journeys_v1";
export const CHECKLIST_CHANGE = "travelone:saved-journeys";
export const CHECKLIST_LIMIT = 12;
const name = z.string().min(1).max(240);
const timestamp = z.string().datetime({ offset: true });
const mode = z.custom<TransportMode>(v => typeof v === "string" && Object.hasOwn(TRANSPORT_MODES, v));
const reference = z.string().max(64).regex(/^[a-zA-Z0-9 ._/-]*$/);
const legSchema = z.object({
  order: z.number().int().min(1).max(12), mode,
  from: name, to: name, provider: name, depart: timestamp, arrive: timestamp,
  needsBooking: z.boolean(), bookedOutside: z.boolean(), reference,
}).strip();
const cardSchema = z.object({
  id: z.string().uuid(),
  origin: name, destination: name, createdAt: timestamp,
  legs: z.array(legSchema).min(1).max(12),
}).strip().refine(card => new Set(card.legs.map(l => l.order)).size === card.legs.length);
export type SavedJourney = z.infer<typeof cardSchema>;
export type SavedLeg = z.infer<typeof legSchema>;

export function parseChecklist(value: string | null): SavedJourney[] {
  if (!value || value.length > 250_000) return [];
  try {
    const items = JSON.parse(value);
    if (!Array.isArray(items)) return [];
    const seen = new Set<string>();
    return items.slice(0, CHECKLIST_LIMIT).flatMap(item => {
      const parsed = cardSchema.safeParse(item);
      if (!parsed.success || seen.has(parsed.data.id)) return [];
      seen.add(parsed.data.id);
      return [parsed.data];
    });
  } catch { return []; }
}

export function snapshotJourney(j: CompleteJourneyOption, id: string, now = new Date()): SavedJourney {
  return cardSchema.parse({
    id, origin: j.originLabel, destination: j.destinationLabel, createdAt: now.toISOString(),
    legs: j.segments.map(s => ({
      order: s.segmentOrder, mode: s.mode, from: s.fromName, to: s.toName,
      provider: s.providerName, depart: s.scheduledDepartAt, arrive: s.scheduledArriveAt,
      needsBooking: !(s.dataSource !== "partner_db" && ["walk", "private_vehicle"].includes(s.mode)),
      bookedOutside: false, reference: "",
    })),
  });
}

function tripIdentity(card: SavedJourney) {
  return JSON.stringify([card.origin, card.destination, card.legs.map(({ order, mode, from, to, provider, depart, arrive }) =>
    [order, mode, from, to, provider, depart, arrive])]);
}

export function addToChecklist(cards: SavedJourney[], item: SavedJourney) {
  const existing = cards.find(card => tripIdentity(card) === tripIdentity(item));
  if (existing) return { cards, card: existing, alreadySaved: true };
  if (cards.length >= CHECKLIST_LIMIT) throw new Error("This browser already has 12 saved journeys. Remove one before saving another.");
  return { cards: [item, ...cards], card: item, alreadySaved: false };
}

export function updateOutsideBooking(cards: SavedJourney[], id: string, order: number, booked: boolean, text: string) {
  const clean = reference.safeParse(text.trim());
  if (!clean.success) throw new Error("Use up to 64 letters, numbers, spaces or . _ / - for the reference.");
  const card = cards.find(item => item.id === id);
  if (!card?.legs.some(leg => leg.order === order && leg.needsBooking)) {
    throw new Error("This leg is no longer in the checklist.");
  }
  return cards.map(item => item !== card ? item : {
    ...item,
    legs: item.legs.map(leg => leg.order !== order ? leg : {
      ...leg, bookedOutside: booked, reference: booked ? clean.data : "",
    }),
  });
}

export function checklistOrder(legs: SavedLeg[]) {
  const remaining = (l: SavedLeg) => l.needsBooking && !l.bookedOutside ? 0 : 1;
  return [...legs].sort((a,b) => remaining(a) - remaining(b) || a.order - b.order);
}

export function savedLegStatus(leg: SavedLeg) {
  return !leg.needsBooking ? "No booking needed" :
    leg.bookedOutside ? "Booked outside TravelOne · not verified" : "Still to book or verify";
}

const plain = (s: string) => s.replace(/[\u0000-\u001F\u007F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g, " ");
export function offlineTripCard(card: SavedJourney) {
  return [
    "TravelOne — Itinerary, not a ticket",
    `${plain(card.origin)} → ${plain(card.destination)}`,
    "These are planning details. Check official tickets, times and pickup points with each operator.",
    "Personal booking references are excluded from this download.",
    "",
    ...[...card.legs].sort((a,b) => a.order - b.order).flatMap(leg => [
      `${leg.order}. ${TRANSPORT_MODES[leg.mode].shortLabel} · ${savedLegStatus(leg)}`,
      `   Planned operator: ${plain(leg.provider)}`,
      `   Pickup: ${plain(leg.from)} · ${formatProposedPickupIST(leg.depart)}`,
      `   Drop-off: ${plain(leg.to)} · ${formatProposedPickupIST(leg.arrive)}`,
      "",
    ]),
  ].join("\n");
}

export function readDeviceChecklist() {
  return parseChecklist(window.localStorage.getItem(CHECKLIST_KEY));
}
export function writeDeviceChecklist(cards: SavedJourney[]) {
  window.localStorage.setItem(CHECKLIST_KEY, JSON.stringify(cards));
  window.dispatchEvent(new Event(CHECKLIST_CHANGE));
}
