import { authenticator } from "otplib";

export function verifyAuthenticatorCode(code: string, secret: string): boolean {
  // Allow a code entered just before the provider's 30-second timer rolled over.
  return authenticator.clone({ window: [1, 0] }).check(code, secret);
}
