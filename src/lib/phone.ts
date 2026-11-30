/**
 * Normalizes Indian & international phone numbers consistently to E.164-like form
 * for contact details and mobile sign-in.
 */
export function normalizePhone(raw: string): string {
  const digitsAndPlus = raw.trim().replace(/[^0-9+]/g, "");
  const digitsOnly = digitsAndPlus.replace(/\+/g, "");
  if (digitsOnly.length === 10) {
    return `+91${digitsOnly}`;
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith("0")) {
    return `+91${digitsOnly.slice(1)}`;
  }
  if (digitsOnly.length >= 11 && digitsOnly.length <= 15) {
    return `+${digitsOnly}`;
  }
  return digitsAndPlus;
}

export function isValidNormalizedPhone(phone: string): boolean {
  return /^\+\d{10,15}$/.test(phone);
}

export function mobileSignInEmail(phone: string): string {
  return `mobile_${phone.slice(1)}@travelone.local`;
}
