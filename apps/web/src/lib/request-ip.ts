import { createHash } from 'node:crypto';

export function requestIpHash(request: Request): string {
  const address =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown';
  return createHash('sha256').update(address).digest('hex');
}
