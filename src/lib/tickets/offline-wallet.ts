export interface OfflineTicketCard {
  bookingId: string;
  bookingCode: string;
  originAddress: string;
  destinationAddress: string;
  savedAt: string;
  tickets: {
    segmentOrder: number;
    mode: string;
    providerName: string;
    providerBookingRef: string | null;
    fromName: string;
    toName: string;
    qrDataUrl: string;
    status: string;
  }[];
}

const STORAGE_KEY = "travelone_offline_tickets_v1";

export function loadOfflineTicketWallet(): OfflineTicketCard[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBookingToOfflineWallet(card: OfflineTicketCard): OfflineTicketCard[] {
  const existing = loadOfflineTicketWallet().filter((c) => c.bookingId !== card.bookingId);
  const next = [card, ...existing].slice(0, 10);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota exceeded
    }
  }
  return next;
}

export function clearOfflineTicketWallet(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem(STORAGE_KEY);
  }
}
