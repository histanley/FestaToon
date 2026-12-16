import { randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Gera um código curto criptograficamente aleatório e não adivinhável para o evento.
 */
export function generateShortCode(length = 8): string {
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[i] ?? 0;
    const index = byte % ALPHABET.length;
    code += ALPHABET.charAt(index);
  }
  return code;
}
