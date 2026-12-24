import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decryptToken, encryptToken, isEncryptedToken, needsEncryption } from '@/lib/plaidTokens'

const TOKEN = 'access-production-1234abcd-5678-efgh'

describe('plaid token encryption', () => {
  const saved = process.env.PLAID_TOKEN_KEY
  beforeEach(() => { process.env.PLAID_TOKEN_KEY = randomBytes(32).toString('base64') })
  afterEach(() => { process.env.PLAID_TOKEN_KEY = saved })

  it('round-trips and never stores the plaintext', () => {
    const enc = encryptToken(TOKEN)
    expect(isEncryptedToken(enc)).toBe(true)
    expect(enc).not.toContain(TOKEN)
    expect(decryptToken(enc)).toBe(TOKEN)
  })

  it('uses a fresh IV each time', () => {
    expect(encryptToken(TOKEN)).not.toBe(encryptToken(TOKEN))
  })

  it('passes legacy plaintext through and flags it for re-encryption', () => {
    expect(decryptToken(TOKEN)).toBe(TOKEN)
    expect(needsEncryption(TOKEN)).toBe(true)
    expect(needsEncryption(encryptToken(TOKEN))).toBe(false)
  })

  it('does not double-encrypt', () => {
    const enc = encryptToken(TOKEN)
    expect(encryptToken(enc)).toBe(enc)
  })

  it('fails closed on a wrong key or tampering, without leaking the token', () => {
    const enc = encryptToken(TOKEN)
    process.env.PLAID_TOKEN_KEY = randomBytes(32).toString('base64')
    expect(() => decryptToken(enc)).toThrow(/wrong PLAID_TOKEN_KEY/)
    try { decryptToken(enc) } catch (e) { expect(String(e)).not.toContain(TOKEN) }
  })

  it('rejects a malformed key', () => {
    process.env.PLAID_TOKEN_KEY = 'too-short'
    expect(() => encryptToken(TOKEN)).toThrow(/32 bytes/)
  })

  it('without a key: stores plaintext (legacy) but cannot read encrypted values', () => {
    const enc = encryptToken(TOKEN)
    delete process.env.PLAID_TOKEN_KEY
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(encryptToken(TOKEN)).toBe(TOKEN)
    expect(needsEncryption(TOKEN)).toBe(false)
    expect(() => decryptToken(enc)).toThrow(/not set/)
    warn.mockRestore()
  })
})
