import { z } from "zod";

// Bcrypt only considers the first 72 UTF-8 bytes. Keep existing password sign-in compatible.
export const newPasswordSchema = z.string()
  .min(8, "Password must be at least 8 characters.")
  .refine(password => Buffer.byteLength(password, "utf8") <= 72, "Password must be at most 72 bytes.");
