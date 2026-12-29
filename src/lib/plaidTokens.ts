// ───────────────────────────────────────────────────────────────────────────
// Plaid access-token encryption at rest — server-only.
//
// plaid_items.access_token is a permanent credential for a bank connection.
// RLS already keeps the table deny-all (service client only), but a leaked
// database dump or a mis-scoped query would still hand the raw tokens over.
// Encrypting them with a key that lives only in the Vercel environment means
// the database alone is not enough to use them.
//
// Format: "enc:v1:<iv>:<tag>:<ciphertext>" (base64 parts, AES-256-GCM,
// 12-byte random IV, 16-byte auth tag). Anything without the prefix is a
// legacy plaintext token and is returned as-is, so rows written before the
// key existed keep syncing; syncPlaidItem re-encrypts them on its next run.
//
// Key: PLAID_TOKEN_KEY = 32 random bytes, base64 (openssl rand -base64 32).
// Set the SAME value in Production and Preview: previews use the real
// database, so a different key would write tokens production can't read.
// Without the key, tokens are stored as before (plaintext) and nothing
// breaks — encryption starts once the key is set and the app redeployed.
// ───────────────────────────────────────────────────────────────────────────

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const PREFIX = 'enc:v1:'
const ALGO = 'aes-256-gcm'

let warnedMissingKey = false

/** The 32-byte key from PLAID_TOKEN_KEY, or null when unset. Throws if malformed. */
export function plaidTokenKey(): Buffer | null {
  const raw = process.env.PLAID_TOKEN_KEY?.trim()
  if (!raw) return null
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) {
    throw new Error('PLAID_TOKEN_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)')
  }
  return key
}

export function isEncryptedToken(value: string): boolean {
  return value.startsWith(PREFIX)
}

/** Encrypt a token for storage. Without a key, returns it unchanged (legacy behaviour). */
export function encryptToken(plain: string): string {
  if (isEncryptedToken(plain)) return plain
  const key = plaidTokenKey()
  if (!key) {
    if (!warnedMissingKey) {
      console.warn('[plaidTokens] PLAID_TOKEN_KEY is not set: Plaid access tokens are stored unencrypted')
      warnedMissingKey = true
    }
    return plain
  }
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGO, key, iv)
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`
}

/** Decrypt a stored token. Plaintext (legacy) tokens pass through. */
export function decryptToken(stored: string): string {
  if (!isEncryptedToken(stored)) return stored
  const key = plaidTokenKey()
  if (!key) throw new Error('Plaid token is encrypted but PLAID_TOKEN_KEY is not set')
  const parts = stored.slice(PREFIX.length).split(':')
  if (parts.length !== 3) throw new Error('Malformed encrypted Plaid token')
  const [iv, tag, ct] = parts.map(p => Buffer.from(p, 'base64'))
  try {
    const decipher = createDecipheriv(ALGO, key, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8')
  } catch {
    // Never echo the token or key; a wrong key and a tampered value look the same.
    throw new Error('Could not decrypt Plaid token (wrong PLAID_TOKEN_KEY?)')
  }
}

/** True when a stored value should be re-encrypted: plaintext and a key is available. */
export function needsEncryption(stored: string): boolean {
  return !isEncryptedToken(stored) && plaidTokenKey() !== null
}
