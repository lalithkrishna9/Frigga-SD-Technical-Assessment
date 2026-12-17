import { randomBytes } from 'node:crypto';

// 32 symbols (no 0/O/1/I/L ambiguity) x 10 chars = 50 bits of entropy.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateInviteCode(length = 10) {
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) code += ALPHABET[bytes[i] % ALPHABET.length];
  return code;
}
