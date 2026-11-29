export type CurrencyCode = "INR" | "USD" | "EUR" | "AED";

export const CURRENCY_RATES_FROM_INR: Record<CurrencyCode, { rate: number; locale: string; symbol: string }> = {
  INR: { rate: 1, locale: "en-IN", symbol: "₹" },
  USD: { rate: 1 / 85, locale: "en-US", symbol: "$" },
  EUR: { rate: 1 / 92, locale: "de-DE", symbol: "€" },
  AED: { rate: 1 / 23.1, locale: "en-AE", symbol: "AED " },
};

export function convertFromINR(amountInr: number, currency: CurrencyCode): number {
  const cfg = CURRENCY_RATES_FROM_INR[currency] || CURRENCY_RATES_FROM_INR.INR;
  return Math.round(amountInr * cfg.rate * 100) / 100;
}

export function formatMoney(amountInr: number | string, currency: CurrencyCode = "INR"): string {
  const num = typeof amountInr === "string" ? parseFloat(amountInr) : amountInr;
  if (Number.isNaN(num)) return currency === "INR" ? "₹0" : `${CURRENCY_RATES_FROM_INR[currency].symbol}0`;
  const converted = convertFromINR(num, currency);
  const cfg = CURRENCY_RATES_FROM_INR[currency] || CURRENCY_RATES_FROM_INR.INR;
  return new Intl.NumberFormat(cfg.locale, {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "INR" ? 0 : 2,
  }).format(converted);
}
