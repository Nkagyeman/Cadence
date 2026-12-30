import crypto from 'node:crypto';

const VERSION_PREFIX = 'v1';
const IV_BYTES = 12;

/**
 * Parses a 32-byte AES-256 key from TOKEN_ENCRYPTION_KEY or ENCRYPTION_KEY
 * (accepts 64-char hex or base64 encoding).
 */
export function resolveEncryptionKey(explicitKey?: string): Buffer {
  const raw =
    explicitKey ?? process.env.TOKEN_ENCRYPTION_KEY ?? process.env.ENCRYPTION_KEY;
  if (!raw) {
    throw new Error('Encryption key is not configured');
  }

  const trimmed = raw.trim();
  let keyBuf: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    keyBuf = Buffer.from(trimmed, 'hex');
  } else {
    keyBuf = Buffer.from(trimmed, 'base64');
  }

  if (keyBuf.length !== 32) {
    throw new Error('Encryption key must decode to exactly 32 bytes');
  }
  return keyBuf;
}

/**
 * Encrypts plaintext with AES-256-GCM using versioned format:
 * v1:<iv_b64url>:<authTag_b64url>:<cipher_b64url>
 */
export function encryptSecret(plaintext: string, explicitKey?: string): string {
  const key = resolveEncryptionKey(explicitKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    VERSION_PREFIX,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

/**
 * Decrypts AES-256-GCM payload. Fails closed on invalid format or auth tag.
 */
export function decryptSecret(payload: string, explicitKey?: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error('Invalid encrypted secret format');
  }

  const [, ivB64, tagB64, cipherB64] = parts;
  const key = resolveEncryptionKey(explicitKey);
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(cipherB64, 'base64url');

  if (iv.length !== IV_BYTES || authTag.length !== 16) {
    throw new Error('Invalid encrypted secret parameters');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
