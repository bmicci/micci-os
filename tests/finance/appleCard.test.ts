// Apple Card statement import: Wallet's CSV and OFX/QFX/QBO exports.
import { describe, expect, it } from 'vitest'
import {
  APPLE_ACCOUNT_NAME, APPLE_INSTITUTION, APPLE_BALANCE_MAX_AGE_DAYS, AppleImportError,
  categorizeApple, isAppleCardCsvHeader, liveBalanceMaxAgeDays, parseAmount, parseAppleStatement,
  parseCsv, parseUsDate, shouldUpdateBalance, splitNewTxns, summarizeApple, toTransactionRows,
} from '@/lib/finance/appleCard'

const CSV = [
  'Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By',
  '11/02/2026,11/03/2026,"WHOLE FOODS MARKET 10260 AUSTIN TX",Whole Foods,Grocery,Purchase,84.12,Brandon Micci',
  '11/04/2026,11/05/2026,"APPLE.COM/BILL ONE APPLE PARK WAY",Apple Services,Other,Purchase,19.95,Brandon Micci',
  '11/05/2026,11/05/2026,"MONTHLY INSTALLMENTS (4 OF 24)",Apple,Installment,Installment,45.79,Brandon Micci',
  '11/10/2026,11/10/2026,"ACH DEPOSIT INTERNET TRANSFER FROM ACCOUNT ENDING IN 1234",Payment,Payment,Payment,-500.00,Brandon Micci',
  '11/12/2026,11/13/2026,"UBER *TRIP HELP.UBER.COM",Uber,Transportation,Purchase,"1,023.40",Brandon Micci',
  '11/14/2026,11/15/2026,"RETURN AMAZON",Amazon,Shopping,Credit,-12.00,Brandon Micci',
  '11/30/2026,11/30/2026,"INTEREST CHARGE",Apple Card,Interest,Interest,3.21,Brandon Micci',
  'not a date,,junk,,,,,',
].join('\r\n')

const OFX = `OFXHEADER:100
DATA:OFXSGML
<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>USD
<BANKTRANLIST><DTSTART>20261101<DTEND>20261130
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261102120000[0:GMT]<TRNAMT>-84.12<FITID>a1<NAME>Whole Foods</STMTTRN>
<STMTTRN><TRNTYPE>PAYMENT<DTPOSTED>20261110<TRNAMT>500.00<FITID>a2<NAME>ACH Deposit Internet transfer</STMTTRN>
<STMTTRN><TRNTYPE>INT<DTPOSTED>20261130<TRNAMT>-3.21<FITID>a3<NAME>Interest Charge</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-45.79<FITID>a4<NAME>Monthly Installments (4 of 24)</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>-1658.47<DTASOF>20261130</LEDGERBAL>
</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`

describe('small parsers', () => {
  it('reads amounts with $, commas and parentheses', () => {
    expect(parseAmount('$1,023.40')).toBe(1023.4)
    expect(parseAmount('(12.00)')).toBe(-12)
    expect(parseAmount('-500')).toBe(-500)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
  })
  it('reads US and ISO dates', () => {
    expect(parseUsDate('11/02/2026')).toBe('2026-11-02')
    expect(parseUsDate('1/2/26')).toBe('2026-01-02')
    expect(parseUsDate('2026-11-02')).toBe('2026-11-02')
    expect(parseUsDate('not a date')).toBeNull()
  })
  it('splits quoted CSV fields with commas and a BOM', () => {
    expect(parseCsv('﻿a,"b, c",d\r\n1,2,3')).toEqual([['a', 'b, c', 'd'], ['1', '2', '3']])
  })
  it('recognises the Apple Card header and nothing else', () => {
    expect(isAppleCardCsvHeader(['Transaction Date', 'Clearing Date', 'Description', 'Merchant', 'Category', 'Type', 'Amount (USD)', 'Purchased By'])).toBe(true)
    expect(isAppleCardCsvHeader(['Date', 'Description', 'Amount'])).toBe(false)
  })
})

describe('categorizeApple', () => {
  it('files payments, installments, interest and Apple services apart from spend', () => {
    expect(categorizeApple('Payment', 'Payment', 'Payment', 'ACH DEPOSIT')).toBe('Card Payment')
    expect(categorizeApple('Installment', 'Installment', 'Apple', 'MONTHLY INSTALLMENTS')).toBe('Debt Service')
    expect(categorizeApple('Interest', 'Interest', 'Apple Card', 'INTEREST CHARGE')).toBe('Fees & Adjustments')
    expect(categorizeApple('Purchase', 'Other', 'Apple Services', 'APPLE.COM/BILL')).toBe('Software & Subscriptions')
    expect(categorizeApple('Purchase', 'Grocery', 'Whole Foods', '')).toBe('Groceries')
    expect(categorizeApple('Purchase', 'Restaurants', 'Taco Deli', '')).toBe('Food & Dining')
    expect(categorizeApple('Purchase', null, 'Somewhere', '')).toBe('Other')
  })
})

describe('parseAppleStatement — CSV', () => {
  const s = parseAppleStatement(CSV, 'Apple Card Transactions - November 2026.csv')

  it('reads every line with the table’s sign (+ spend, − money in)', () => {
    expect(s.format).toBe('csv')
    expect(s.txns).toHaveLength(7)
    expect(s.unreadable).toBe(1)
    expect(s.periodStart).toBe('2026-11-02')
    expect(s.periodEnd).toBe('2026-11-30')
    expect(s.balance).toBeNull()
    const pay = s.txns.find(t => t.category === 'Card Payment')!
    expect(pay.amount).toBe(-500)
    expect(s.txns.find(t => t.merchant === 'Uber')!.amount).toBe(1023.4)
  })

  it('summarises spend net of refunds, payments, installments and interest', () => {
    expect(summarizeApple(s.txns)).toEqual({
      count: 7, spend: 84.12 + 19.95 + 1023.4 - 12, payments: 500, installments: 45.79, interestAndFees: 3.21,
    })
  })

  it('rejects a CSV that is not an Apple Card export', () => {
    expect(() => parseAppleStatement('Date,Amount\n11/01/2026,5', 'x.csv')).toThrow(AppleImportError)
    expect(() => parseAppleStatement('  ', 'x.csv')).toThrow(AppleImportError)
  })
})

describe('parseAppleStatement — OFX', () => {
  const s = parseAppleStatement(OFX, 'Apple Card.qfx')

  it('flips OFX signs and reads the statement balance', () => {
    expect(s.format).toBe('ofx')
    expect(s.txns.map(t => [t.date, t.amount, t.category])).toEqual([
      ['2026-11-02', 84.12, 'Other'],
      ['2026-11-05', 45.79, 'Debt Service'],
      ['2026-11-10', -500, 'Card Payment'],
      ['2026-11-30', 3.21, 'Fees & Adjustments'],
    ])
    expect(s.balance).toBe(1658.47)
    expect(s.balanceAsOf).toBe('2026-11-30')
  })
})

describe('splitNewTxns', () => {
  const s = parseAppleStatement(CSV)

  it('skips everything on a re-import', () => {
    const existing = s.txns.map(t => ({ transaction_date: t.date, amount: t.amount }))
    const { fresh, duplicates } = splitNewTxns(s.txns, existing)
    expect(fresh).toEqual([])
    expect(duplicates).toHaveLength(7)
  })

  it('matches the same lines from the other file format (different merchant text)', () => {
    const ofx = parseAppleStatement(OFX)
    const existing = ofx.txns.map(t => ({ transaction_date: `${t.date}T00:00:00`, amount: String(t.amount) }))
    const { fresh } = splitNewTxns(s.txns, existing)
    expect(fresh.map(t => t.merchant)).toEqual(['Apple Services', 'Uber', 'Amazon'])
  })

  it('keeps a second real charge of the same size on the same day', () => {
    const t = s.txns[0]
    const { fresh } = splitNewTxns([t, { ...t }], [{ transaction_date: t.date, amount: t.amount }])
    expect(fresh).toHaveLength(1)
  })
})

describe('toTransactionRows', () => {
  it('shapes rows like bank-synced ones under the Apple Card account', () => {
    const [row] = toTransactionRows('u1', parseAppleStatement(CSV).txns)
    expect(row).toEqual({
      user_id: 'u1', transaction_date: '2026-11-02', date: '2026-11-02', merchant: 'Whole Foods', amount: 84.12,
      category: 'Groceries', account_name: APPLE_ACCOUNT_NAME, is_income: false,
      raw_description: 'WHOLE FOODS MARKET 10260 AUSTIN TX', plaid_txn_id: null,
    })
  })
})

describe('balances', () => {
  it('never rolls the balance back to an older statement', () => {
    expect(shouldUpdateBalance(null, '2026-11-30')).toBe(true)
    expect(shouldUpdateBalance('2026-11-30T12:00:00Z', '2026-12-12')).toBe(true)
    expect(shouldUpdateBalance('2026-11-30T12:00:00Z', '2026-11-30')).toBe(true)
    expect(shouldUpdateBalance('2026-11-30T12:00:00Z', '2026-10-31')).toBe(false)
  })
  it('gives imported balances a monthly age cap and bank rows their own', () => {
    expect(liveBalanceMaxAgeDays({ institution: APPLE_INSTITUTION }, 3)).toBe(APPLE_BALANCE_MAX_AGE_DAYS)
    expect(liveBalanceMaxAgeDays({ institution: 'Chase' }, 3)).toBe(3)
    expect(liveBalanceMaxAgeDays({ institution: null }, 3)).toBe(3)
  })
})
