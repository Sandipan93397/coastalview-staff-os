import { hash, verify } from "@node-rs/argon2";
import bcrypt from "bcryptjs";

// Argon2id options (OWASP recommendations: t=3, m=64MB, p=1, but for Node memory efficiency t=2, m=19MB, p=1)
const ARGON2_OPTIONS = {
  memoryCost: 19456, // 19 MB
  timeCost: 2,
  parallelism: 1
};

export async function hashPassword(password: string): Promise<string> {
  return await hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hashOrBcrypt: string, candidate: string): Promise<boolean> {
  if (!hashOrBcrypt || !candidate) return false;
  // If hash starts with $argon2, use argon2 verification
  if (hashOrBcrypt.startsWith("$argon2")) {
    try {
      return await verify(hashOrBcrypt, candidate);
    } catch {
      return false;
    }
  }
  // Graceful fallback for existing bcrypt hashes
  try {
    return await bcrypt.compare(candidate, hashOrBcrypt);
  } catch {
    return false;
  }
}

export async function hashPin(pin: string): Promise<string> {
  return await hash(pin, ARGON2_OPTIONS);
}

export async function verifyPin(pinHash: string, candidate: string): Promise<boolean> {
  if (!pinHash || !candidate) return false;
  try {
    return await verify(pinHash, candidate);
  } catch {
    return false;
  }
}

export function validateStrongPassword(password: string): { valid: boolean; reason?: string } {
  if (!password || password.length < 10) {
    return { valid: false, reason: "Password must be at least 10 characters long" };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one uppercase letter (A-Z)" };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one lowercase letter (a-z)" };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one numeric digit (0-9)" };
  }
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one special symbol" };
  }
  return { valid: true };
}
