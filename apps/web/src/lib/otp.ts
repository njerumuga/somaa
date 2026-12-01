import { createHmac, randomInt } from 'node:crypto';

function getOtpSecret(): string {
  const secret = process.env.GATE_OTP_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('GATE_OTP_SECRET must contain at least 32 bytes.');
  }
  return secret;
}

export function generateSixDigitOtp(): string {
  return String(randomInt(100_000, 1_000_000));
}

export function hashOneTimeCode(
  schoolId: string,
  purpose: 'transport' | 'pickup',
  recordId: string,
  code: string,
): string {
  return createHmac('sha256', getOtpSecret())
    .update(`${schoolId}:${purpose}:${recordId}:${code}`)
    .digest('hex');
}

export function hashTransportSessionToken(token: string): string {
  return createHmac('sha256', getOtpSecret())
    .update(`transport-session:${token}`)
    .digest('hex');
}

