import crypto from "crypto";

export function getEncryptionSecretRaw(): string {
  const raw = process.env.ENCRYPTION_KEY?.trim() || process.env.AUTH_SECRET?.trim() || "";
  if (process.env.NODE_ENV === "production" && raw.length < 32) {
    throw new Error(
      "SECURITY FATAL: ENCRYPTION_KEY (or AUTH_SECRET) must be configured with at least 32 characters in production."
    );
  }
  return raw || "dev-only-local-encryption-key-never-used-in-production";
}

function getAesKey(): Buffer {
  return crypto.createHash("sha256").update(getEncryptionSecretRaw()).digest();
}

export function encryptSecret(plainText: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(cipherText: string): string {
  const parts = cipherText.split(":");
  if (parts.length !== 3) throw new Error("Malformed encrypted payload");
  const [ivHex, tagHex, encHex] = parts;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getAesKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function randomTokenHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}
