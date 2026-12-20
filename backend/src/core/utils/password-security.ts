import { randomInt } from 'crypto';

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*+-_?';
const ALL = LOWER + UPPER + DIGITS + SYMBOLS;

/** 16 cryptographically random characters, including every class; no ambiguous lookalikes. */
export function generateTemporaryPassword(): string {
  const chars = [LOWER, UPPER, DIGITS, SYMBOLS].map((group) => group[randomInt(group.length)]);
  while (chars.length < 16) chars.push(ALL[randomInt(ALL.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** Admin-chosen passwords must be 12+ chars and include lower, upper, digit and symbol. */
export function validAdminPassword(password: string): boolean {
  return typeof password === 'string' && password.length >= 12 && password.length <= 50 &&
    /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
}

/** Legacy tokens and rows had no version; a reset or forced change advances it. */
export function sessionVersion(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function sessionVersionMatches(tokenVersion: unknown, storedVersion: unknown): boolean {
  return sessionVersion(tokenVersion) === sessionVersion(storedVersion);
}

export function validNewPassword(password: string): boolean {
  return typeof password === 'string' && password.length >= 6 && password.length <= 50;
}
