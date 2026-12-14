// ───────────────────────────────────────────────────────────────────────────
// Apple Card statement import — pure functions, no I/O.
//
// Apple Card can't link through Plaid, so Brandon exports a statement from
// Wallet (Apple Card → Card Balance → Statements → Export Transactions) and
// drops it on /import. Apple offers CSV and OFX/QFX/QBO; CSV is the better
// file because it carries Apple's category and transaction type.
//
//   CSV header: Transaction Date, Clearing Date, Description, Merchant,
//               Category, Type, Amount (USD), Purchased By
//               Amount: + = purchase / installment / interest, − = payment / refund
//   OFX/QFX/QBO: <STMTTRN> blocks (TRNAMT − = charge) and <LEDGERBAL>, the
//               one place a balance comes in the file. CSV has no balance;
//               Brandon types the Card Balance shown in Wallet instead.
//
// Rows land in `transactions` with the same shape and sign as Plaid rows
// (+ = spend, − = money in) under account_name "Apple Card", so spend
// categories, the subscription checker and the cash projection read them
// without changes.
//
// Apple Card Monthly Installments: the device purchase itself is financed
// outside the card balance; each month an "Installment" line posts to the
// card. Those lines are filed as Debt Service (a real monthly cost, like
// the HELOC payment) rather than a shopping category. The unbilled
// remainder stays on the manual "Apple Card installments" debt row.
// ───────────────────────────────────────────────────────────────────────────

export const APPLE_ACCOUNT_NAME = 'Apple Card'
/** Marks the accounts row this importer owns (the Mar 2026 seed row has no institution). */
export const APPLE_INSTITUTION = 'Apple Card (statement import)'
export const APPLE_ACCOUNT_TYPE = 'credit card'
/** An imported balance stays in the live debt view this long (statements are monthly). */
export const APPLE_BALANCE_MAX_AGE_DAYS = 45
export const APPLE_MAX_FILE_BYTES = 2_000_000

export type AppleFormat = 'csv' | 'ofx'

export interface AppleTxn {
  /** Transaction date, YYYY-MM-DD. */
  date: string
  merchant: string
  description: string
  /** Signed like the transactions table: + = spend, − = money in. */
  amount: number
  /** Apple's type (Purchase, Payment, Installment, …) or the OFX TRNTYPE. */
  type: string
  /** Apple's own category, when the file has one. */
  appleCategory: string | null
  /** The app's category. */
  category: string
}

export interface AppleStatement {
  format: AppleFormat
  txns: AppleTxn[]
  /** Rows the parser couldn't read (no date or amount). */
  unreadable: number
  /** Amount owed per the file (OFX only); null when the file has none. */
  balance: number | null
  /** YYYY-MM-DD the file's balance is as of. */
  balanceAsOf: string | null
  /** First and last transaction dates, or null for an empty file. */
  periodStart: string | null
  periodEnd: string | null
}

export class AppleImportError extends Error {}

// ── Categories ────────────────────────────────────────────────────────────

const APPLE_CATEGORY_MAP: Record<string, string> = {
  restaurants: 'Food & Dining',
  restaurant: 'Food & Dining',
  'food & drink': 'Food & Dining',
  alcohol: 'Food & Dining',
  grocery: 'Groceries',
  groceries: 'Groceries',
  shopping: 'Shopping',
  transportation: 'Transportation',
  gas: 'Transportation',
  airlines: 'Travel',
  hotels: 'Travel',
  travel: 'Travel',
  entertainment: 'Entertainment',
  medical: 'Health & Wellness',
  health: 'Health & Wellness',
  utilities: 'Bills & Utilities',
}

const APPLE_SERVICES = /apple\s*services|apple\.com\/bill|itunes|apple\s*one\b|icloud/i
const PAYMENT_TEXT = /payment|ach\s*deposit|internet\s*transfer|thank\s*you/i
const INSTALLMENT_TEXT = /installment/i
const INTEREST_TEXT = /interest\s*charge|^interest\b/i

/**
 * The app's category for one Apple Card line. Structural types (payments,
 * installments, interest) win over Apple's merchant category so the spend
 * math excludes or files them correctly.
 */
export function categorizeApple(type: string, appleCategory: string | null, merchant: string, description: string): string {
  const t = type.trim().toLowerCase()
  const c = (appleCategory ?? '').trim().toLowerCase()
  const text = `${merchant} ${description}`
  if (t === 'payment' || c === 'payment' || (t === 'credit' && PAYMENT_TEXT.test(text) && !c)) return 'Card Payment'
  if (t === 'installment' || t === 'installments' || c === 'installment' || c === 'installments') return 'Debt Service'
  if (t === 'interest' || t === 'int' || c === 'interest' || INTEREST_TEXT.test(text)) return 'Fees & Adjustments'
  if (t.includes('adjustment') || t === 'fee') return 'Fees & Adjustments'
  if (APPLE_SERVICES.test(text)) return 'Software & Subscriptions'
  if (c && APPLE_CATEGORY_MAP[c]) return APPLE_CATEGORY_MAP[c]
  return 'Other'
}

// ── Small parsers ─────────────────────────────────────────────────────────

/** "$1,234.56" · "-12.30" · "(12.30)" → number, or null. */
export function parseAmount(raw: string | undefined | null): number | null {
  if (raw == null) return null
  let s = String(raw).trim()
  if (!s) return null
  let neg = false
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1) }
  s = s.replace(/[$,\s]/g, '')
  if (!/^[+-]?\d*\.?\d+$/.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return Math.round((neg ? -n : n) * 100) / 100
}

/** MM/DD/YYYY (or MM/DD/YY, or YYYY-MM-DD) → YYYY-MM-DD, or null. */
export function parseUsDate(raw: string | undefined | null): string | null {
  if (!raw) return null
  const s = String(raw).trim()
  const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/)
  if (mdy) {
    const y = mdy[3].length === 2 ? 2000 + Number(mdy[3]) : Number(mdy[3])
    const m = Number(mdy[1]), d = Number(mdy[2])
    if (m < 1 || m > 12 || d < 1 || d > 31) return null
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return iso ? s : null
}

/** OFX date "20261130120000.000[-8:PST]" → "2026-11-30". */
export function parseOfxDate(raw: string | undefined | null): string | null {
  const m = String(raw ?? '').trim().match(/^(\d{4})(\d{2})(\d{2})/)
  if (!m) return null
  const mo = Number(m[2]), d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  return `${m[1]}-${m[2]}-${m[3]}`
}

/** RFC 4180 CSV → rows of cells. Handles quotes, escaped quotes, CRLF and a BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += ch
      continue
    }
    if (ch === '"') quoted = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(c => c.trim() !== '')) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some(c => c.trim() !== '')) rows.push(row)
  return rows
}

const norm = (h: string) => h.toLowerCase().replace(/\s+/g, ' ').trim()

/** True for Apple Card's CSV export header. */
export function isAppleCardCsvHeader(headers: string[]): boolean {
  const h = new Set(headers.map(norm))
  return h.has('amount (usd)') && h.has('transaction date') && (h.has('clearing date') || h.has('purchased by'))
}

function finish(format: AppleFormat, txns: AppleTxn[], unreadable: number, balance: number | null, balanceAsOf: string | null): AppleStatement {
  const dates = txns.map(t => t.date).sort()
  return {
    format,
    txns: [...txns].sort((a, b) => a.date.localeCompare(b.date)),
    unreadable,
    balance,
    balanceAsOf,
    periodStart: dates[0] ?? null,
    periodEnd: dates.at(-1) ?? null,
  }
}

// ── CSV ───────────────────────────────────────────────────────────────────

export function parseAppleCsv(text: string): AppleStatement {
  const rows = parseCsv(text)
  const headerIdx = rows.findIndex(r => isAppleCardCsvHeader(r))
  if (headerIdx < 0) {
    throw new AppleImportError('This CSV doesn’t look like an Apple Card export (no “Transaction Date” and “Amount (USD)” columns).')
  }
  const header = rows[headerIdx].map(norm)
  const col = (name: string) => header.indexOf(name)
  const iDate = col('transaction date')
  const iClear = col('clearing date')
  const iDesc = col('description')
  const iMerchant = col('merchant')
  const iCat = col('category')
  const iType = col('type')
  const iAmt = col('amount (usd)')

  const txns: AppleTxn[] = []
  let unreadable = 0
  for (const r of rows.slice(headerIdx + 1)) {
    const cell = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '')
    const date = parseUsDate(cell(iDate)) ?? parseUsDate(cell(iClear))
    const raw = parseAmount(cell(iAmt))
    if (!date || raw == null) { unreadable++; continue }
    if (raw === 0) continue // $0 lines (e.g. an installment plan's opening line) move nothing
    const description = cell(iDesc)
    const merchant = cell(iMerchant) || description || 'Apple Card'
    const type = cell(iType) || 'Purchase'
    const appleCategory = cell(iCat) || null
    txns.push({
      date,
      merchant,
      description: description || merchant,
      amount: raw, // Apple: + = purchase, − = payment/credit — same as ours
      type,
      appleCategory,
      category: categorizeApple(type, appleCategory, merchant, description),
    })
  }
  return finish('csv', txns, unreadable, null, null)
}

// ── OFX / QFX / QBO ───────────────────────────────────────────────────────

/** Value of <TAG> in an SGML or XML OFX fragment. */
function ofxField(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}>\\s*([^<\\r\\n]*)`, 'i'))
  return m ? m[1].trim() : null
}

const decodeEntities = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")

export function isOfx(text: string): boolean {
  return /OFXHEADER|<OFX>/i.test(text.slice(0, 4000))
}

export function parseAppleOfx(text: string): AppleStatement {
  if (!isOfx(text)) throw new AppleImportError('This file isn’t an OFX, QFX or QBO export.')
  const blocks = text.split(/<STMTTRN>/i).slice(1).map(b => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0])
  const txns: AppleTxn[] = []
  let unreadable = 0
  for (const b of blocks) {
    const date = parseOfxDate(ofxField(b, 'DTPOSTED')) ?? parseOfxDate(ofxField(b, 'DTUSER'))
    const trnamt = parseAmount(ofxField(b, 'TRNAMT'))
    if (!date || trnamt == null) { unreadable++; continue }
    if (trnamt === 0) continue
    const name = decodeEntities(ofxField(b, 'NAME') ?? ofxField(b, 'PAYEE') ?? '')
    const memo = decodeEntities(ofxField(b, 'MEMO') ?? '')
    const merchant = name || memo || 'Apple Card'
    const trnType = (ofxField(b, 'TRNTYPE') ?? '').toUpperCase()
    // OFX on a card: − = charge, + = payment/credit. Ours is the reverse.
    const amount = Math.round(-trnamt * 100) / 100
    let type = trnType === 'PAYMENT' ? 'Payment'
      : trnType === 'INT' ? 'Interest'
      : trnType === 'FEE' || trnType === 'SRVCHG' ? 'Fee'
      : INSTALLMENT_TEXT.test(`${name} ${memo}`) ? 'Installment'
      : amount < 0 ? 'Credit' : 'Purchase'
    if (type === 'Credit' && PAYMENT_TEXT.test(`${name} ${memo}`)) type = 'Payment'
    txns.push({
      date,
      merchant,
      description: memo || name || merchant,
      amount,
      type,
      appleCategory: null,
      category: categorizeApple(type, null, merchant, memo),
    })
  }
  const ledger = text.split(/<LEDGERBAL>/i)[1] ?? ''
  const balAmt = parseAmount(ofxField(ledger, 'BALAMT'))
  // OFX reports a card balance from the bank's side: − = owed.
  const balance = balAmt == null ? null : Math.round(-balAmt * 100) / 100
  const balanceAsOf = parseOfxDate(ofxField(ledger, 'DTASOF'))
  return finish('ofx', txns, unreadable, balance, balance == null ? null : balanceAsOf)
}

/** Parse either export. Throws AppleImportError with a readable message. */
export function parseAppleStatement(text: string, filename = ''): AppleStatement {
  if (!text.trim()) throw new AppleImportError('The file is empty.')
  if (isOfx(text) || /\.(ofx|qfx|qbo)$/i.test(filename)) return parseAppleOfx(text)
  return parseAppleCsv(text)
}

// ── Dedup and rows ────────────────────────────────────────────────────────

export interface ExistingTxn {
  transaction_date: string
  amount: number | string
}

const dedupKey = (date: string, amount: number) => `${String(date).slice(0, 10)}|${Math.round(amount * 100)}`

/**
 * Split parsed lines into new ones and ones already in the database.
 * Matches on date + amount, one existing row per incoming line, so
 * re-importing the same statement (or an overlapping date range, or the
 * same statement in the other file format, whose merchant text differs)
 * adds nothing, while two real same-day charges of equal size in a new
 * statement both land.
 */
export function splitNewTxns(txns: AppleTxn[], existing: ExistingTxn[]): { fresh: AppleTxn[]; duplicates: AppleTxn[] } {
  const pool = new Map<string, number>()
  for (const e of existing) {
    const k = dedupKey(e.transaction_date, Number(e.amount))
    pool.set(k, (pool.get(k) ?? 0) + 1)
  }
  const fresh: AppleTxn[] = []
  const duplicates: AppleTxn[] = []
  for (const t of txns) {
    const k = dedupKey(t.date, t.amount)
    const left = pool.get(k) ?? 0
    if (left > 0) { pool.set(k, left - 1); duplicates.push(t) } else fresh.push(t)
  }
  return { fresh, duplicates }
}

/** Rows for the transactions table, shaped like Plaid's (plaid_insert_transactions RPC). */
export function toTransactionRows(userId: string, txns: AppleTxn[]) {
  return txns.map(t => ({
    user_id: userId,
    transaction_date: t.date,
    date: t.date, // legacy NOT NULL column — mirror transaction_date
    merchant: t.merchant,
    amount: t.amount,
    category: t.category,
    account_name: APPLE_ACCOUNT_NAME,
    is_income: t.category === 'Income',
    raw_description: t.description,
    plaid_txn_id: null,
  }))
}

export interface AppleSummary {
  count: number
  /** Purchases net of refunds (what counts as spend). */
  spend: number
  /** Payments made to the card (shown positive). */
  payments: number
  installments: number
  interestAndFees: number
}

export function summarizeApple(txns: AppleTxn[]): AppleSummary {
  const r = (n: number) => Math.round(n * 100) / 100
  let spend = 0, payments = 0, installments = 0, fees = 0
  for (const t of txns) {
    if (t.category === 'Card Payment') payments += -t.amount
    else if (t.category === 'Debt Service') installments += t.amount
    else if (t.category === 'Fees & Adjustments') fees += t.amount
    else spend += t.amount
  }
  return { count: txns.length, spend: r(spend), payments: r(payments), installments: r(installments), interestAndFees: r(fees) }
}

/**
 * Whether a balance as of `incomingAsOf` should replace the stored one.
 * Importing an older statement after a newer one must not roll the card
 * balance back.
 */
export function shouldUpdateBalance(storedAsOf: string | null | undefined, incomingAsOf: string): boolean {
  if (!storedAsOf) return true
  return incomingAsOf >= String(storedAsOf).slice(0, 10)
}

/** Age cap for a live account balance: imported statements are monthly, bank syncs daily. */
export function liveBalanceMaxAgeDays(a: { institution: string | null }, bankMaxDays: number): number {
  return a.institution === APPLE_INSTITUTION ? APPLE_BALANCE_MAX_AGE_DAYS : bankMaxDays
}
