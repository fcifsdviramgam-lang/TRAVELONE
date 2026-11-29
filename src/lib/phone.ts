/**
 * Normalizes Indian & international phone numbers consistently to E.164-like form
 * so profile edits and Mobile OTP sign-in always resolve to the same account.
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
