export const BOOKING_LIFECYCLE_STATES = [
  "DRAFT",
  "SEARCHING",
  "OPTIONS_AVAILABLE",
  "VERIFYING_AVAILABILITY",
  "AWAITING_USER_APPROVAL",
  "AWAITING_PAYMENT",
  "PAYMENT_AUTHORIZED",
  "PAYMENT_VERIFIED",
  "BOOKING_IN_PROGRESS",
  "PARTIALLY_BOOKED",
  "BOOKING_CONFIRMED",
  "BOOKING_FAILED",
  "RECOVERY_REQUIRED",
  "CANCELLATION_PENDING",
  "REFUND_PENDING",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
  "CANCELLED",
  "TRIP_COMPLETED",
] as const;

export type BookingLifecycleState = (typeof BOOKING_LIFECYCLE_STATES)[number];

export const LIFECYCLE_STAGE_MESSAGES: Record<BookingLifecycleState, string> = {
  DRAFT: "Preparing your travel requirements…",
  SEARCHING: "Searching transportation providers…",
  OPTIONS_AVAILABLE: "Multi-modal journey options ready for comparison.",
  VERIFYING_AVAILABILITY: "Verifying seat availability and checking final fare…",
  AWAITING_USER_APPROVAL: "Waiting for your explicit itinerary & fare approval…",
  AWAITING_PAYMENT: "Waiting for secure payment…",
  PAYMENT_AUTHORIZED: "Payment authorized by gateway.",
  PAYMENT_VERIFIED: "Payment verified securely on server.",
  BOOKING_IN_PROGRESS: "Executing authorized bookings across transport providers…",
  PARTIALLY_BOOKED: "Some segments confirmed; recovery check in progress.",
  BOOKING_CONFIRMED: "All journey segments confirmed.",
  BOOKING_FAILED: "Booking could not be completed; rollback executed.",
  RECOVERY_REQUIRED: "Manual or traveler-approved recovery required for affected segment.",
  CANCELLATION_PENDING: "Submitting segment cancellations to providers…",
  REFUND_PENDING: "Initiating eligible refund with payment gateway…",
  PARTIALLY_REFUNDED: "Partial refund processed (non-refundable provider fees disclosed).",
  REFUNDED: "Full refund processed.",
  CANCELLED: "Journey cancelled.",
  TRIP_COMPLETED: "Journey completed.",
};

const VALID_LIFECYCLE_TRANSITIONS: Record<BookingLifecycleState, BookingLifecycleState[]> = {
  DRAFT: ["SEARCHING", "CANCELLED"],
  SEARCHING: ["OPTIONS_AVAILABLE", "BOOKING_FAILED", "CANCELLED"],
  OPTIONS_AVAILABLE: ["VERIFYING_AVAILABILITY", "SEARCHING", "CANCELLED"],
  VERIFYING_AVAILABILITY: ["AWAITING_USER_APPROVAL", "OPTIONS_AVAILABLE", "BOOKING_FAILED"],
  AWAITING_USER_APPROVAL: ["AWAITING_PAYMENT", "OPTIONS_AVAILABLE", "CANCELLED"],
  AWAITING_PAYMENT: ["PAYMENT_AUTHORIZED", "PAYMENT_VERIFIED", "CANCELLED"],
  PAYMENT_AUTHORIZED: ["PAYMENT_VERIFIED", "REFUND_PENDING", "CANCELLED"],
  PAYMENT_VERIFIED: ["BOOKING_IN_PROGRESS", "REFUND_PENDING"],
  BOOKING_IN_PROGRESS: ["BOOKING_CONFIRMED", "PARTIALLY_BOOKED", "BOOKING_FAILED", "RECOVERY_REQUIRED"],
  PARTIALLY_BOOKED: ["BOOKING_CONFIRMED", "RECOVERY_REQUIRED", "CANCELLATION_PENDING", "PARTIALLY_REFUNDED"],
  BOOKING_CONFIRMED: ["TRIP_COMPLETED", "CANCELLATION_PENDING", "RECOVERY_REQUIRED"],
  BOOKING_FAILED: ["REFUND_PENDING", "REFUNDED", "RECOVERY_REQUIRED"],
  RECOVERY_REQUIRED: ["BOOKING_CONFIRMED", "CANCELLATION_PENDING", "REFUND_PENDING", "PARTIALLY_REFUNDED", "REFUNDED"],
  CANCELLATION_PENDING: ["CANCELLED", "REFUND_PENDING", "PARTIALLY_REFUNDED", "REFUNDED"],
  REFUND_PENDING: ["PARTIALLY_REFUNDED", "REFUNDED"],
  PARTIALLY_REFUNDED: ["CANCELLED"],
  REFUNDED: ["CANCELLED"],
  CANCELLED: [],
  TRIP_COMPLETED: [],
};

export function canTransitionLifecycle(
  from: BookingLifecycleState,
  to: BookingLifecycleState
): boolean {
  if (from === to) return true;
  return (VALID_LIFECYCLE_TRANSITIONS[from] || []).includes(to);
}

export function getSegmentBookingProgressMessage(mode: string): string {
  switch (mode) {
    case "flight":
      return "Booking your flight…";
    case "train":
    case "suburban_train":
      return "Booking your train…";
    case "govt_bus":
    case "private_bus":
    case "intercity_bus":
      return "Booking your bus…";
    case "cab":
    case "auto":
    case "bike_taxi":
    case "shuttle":
      return "Confirming your connecting taxi / transfer…";
    case "metro":
      return "Generating your metro transit pass…";
    case "ferry":
      return "Reserving your ferry crossing…";
    default:
      return `Confirming your ${mode} segment…`;
  }
}
