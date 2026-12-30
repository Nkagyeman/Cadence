import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../crypto.js';
import {
  generateIntegrationToken,
  hashIntegrationToken,
  safeEqual,
} from '../tokens.js';

describe('Turn 5: Crypto & integration token hashing', () => {
  const testHexKey = crypto.randomBytes(32).toString('hex');

  it('round-trips AES-256-GCM encryption and rejects tampered payloads', () => {
    const encrypted = encryptSecret('ya29.super-secret-oauth-token', testHexKey);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(decryptSecret(encrypted, testHexKey)).toBe('ya29.super-secret-oauth-token');

    const parts = encrypted.split(':');
    const tampered = [
      parts[0],
      parts[1],
      parts[2],
      `${parts[3].slice(0, -2)}AA`,
    ].join(':');
    expect(() => decryptSecret(tampered, testHexKey)).toThrow();
    expect(() => decryptSecret('not-encrypted', testHexKey)).toThrow();
  });

  it('hashes integration tokens deterministically and verifies via safeEqual', () => {
    const raw = generateIntegrationToken();
    expect(raw.length).toBeGreaterThanOrEqual(40);
    const hashA = hashIntegrationToken(raw);
    const hashB = hashIntegrationToken(raw);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(safeEqual(hashA, hashB)).toBe(true);
    expect(
      safeEqual(hashA, hashA.slice(0, -1) + (hashA.endsWith('a') ? 'b' : 'a'))
    ).toBe(false);
    expect(safeEqual('short', 'longer')).toBe(false);
  });
});
