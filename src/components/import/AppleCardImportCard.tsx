'use client'

// Apple Card statement import for the Import Center. Apple Card can't link
// through Plaid, so Brandon exports a statement from Wallet each month and
// drops it here. Preview first (nothing saved), then Import.

import { useCallback, useEffect, useRef, useState } from 'react'
import { CreditCard, Upload, AlertTriangle, CheckCircle2 } from 'lucide-react'

interface Status {
  balance: number | null
  balanceAsOf: string | null
  throughDate: string | null
  lastImportAt: string | null
  transactionCount: number
}

interface Result {
  mode: 'preview' | 'commit'
  format: 'csv' | 'ofx'
  periodStart: string
  periodEnd: string
  summary: { count: number; spend: number; payments: number; installments: number; interestAndFees: number }
  newCount: number
  duplicateCount: number
  unreadable: number
  balance: number | null
  balanceAsOf: string | null
  sample?: { date: string; merchant: string; amount: number; category: string }[]
  imported?: number
  collapsed?: number
  balanceUpdated?: boolean
  status?: Status
}

const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

const shortDate = (d: string | null) =>
  d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'

function daysSince(d: string | null): number | null {
  if (!d) return null
  return Math.floor((Date.now() - new Date(`${d.slice(0, 10)}T12:00:00`).getTime()) / 86400000)
}

async function readJson(res: Response): Promise<Record<string, any>> {
  const text = await res.text()
  try { return JSON.parse(text) } catch { return { error: `Unexpected server response (${res.status})` } }
}

export default function AppleCardImportCard() {
  const [status, setStatus] = useState<Status | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [balance, setBalance] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch('/api/import/apple-card').then(readJson).then(j => { if (!j.error) setStatus(j as Status) }).catch(() => {})
  }, [])

  const send = useCallback(async (mode: 'preview' | 'commit', f: File, bal: string) => {
    setBusy(mode)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('file', f)
      fd.append('mode', mode)
      if (bal.trim()) fd.append('balance', bal.trim())
      const res = await fetch('/api/import/apple-card', { method: 'POST', body: fd })
      const j = await readJson(res)
      if (!res.ok || j.error) { setError(j.error ?? 'Import failed'); setResult(null); return }
      const r = j as Result
      setResult(r)
      // An OFX file carries the balance; show it so it can be checked or changed.
      if (mode === 'preview' && !bal.trim() && r.balance !== null) setBalance(r.balance.toFixed(2))
      if (mode === 'commit' && r.status) { setStatus(r.status); setFile(null); if (inputRef.current) inputRef.current.value = '' }
    } catch {
      setError('Couldn’t reach the server. Try again.')
    } finally {
      setBusy(null)
    }
  }, [])

  const onPick = (f: File | null) => {
    setFile(f)
    setResult(null)
    setError(null)
    setBalance('')
    if (f) void send('preview', f, '')
  }

  const age = daysSince(status?.throughDate ?? null)
  const stale = age === null || age > 35
  const committed = result?.mode === 'commit'

  return (
    <div className="glass-card p-5">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h3 className="text-[13px] font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
          <CreditCard size={15} strokeWidth={2} className="text-[var(--accent-cyan)]" />
          Apple Card statements
        </h3>
        {status && (
          <span className="text-[10.5px]" style={{ color: stale ? '#f59e0b' : 'var(--text-muted)' }}>
            {status.throughDate ? `Through ${shortDate(status.throughDate)}` : 'Not imported yet'}
          </span>
        )}
      </div>
      <p className="text-[11.5px] mb-4" style={{ color: 'var(--text-muted)' }}>
        Apple Card doesn’t connect to Plaid. In Wallet, open Apple Card → Card Balance → Statements,
        pick a month, tap Export Transactions and choose CSV. Drop the file here once a month;
        lines already imported are skipped.
      </p>

      {status && status.transactionCount > 0 && (
        <div className="text-[11px] mb-3" style={{ color: 'var(--text-muted)' }}>
          {status.transactionCount} lines imported
          {status.balance !== null && <> · balance {money(Number(status.balance))} as of {shortDate(status.balanceAsOf)}</>}
          {status.lastImportAt && <> · last import {shortDate(status.lastImportAt)}</>}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[11.5px] font-semibold px-3 py-2 rounded-lg flex items-center gap-1.5 cursor-pointer"
          style={{ background: 'rgba(var(--accent-rgb), 0.1)', color: 'var(--accent-cyan)', border: '1px solid rgba(var(--accent-rgb), 0.3)' }}>
          <Upload size={13} />
          {file ? file.name : 'Choose export'}
          <input ref={inputRef} type="file" accept=".csv,.ofx,.qfx,.qbo,text/csv" className="hidden"
            onChange={e => onPick(e.target.files?.[0] ?? null)} />
        </label>

        <label className="flex flex-col gap-1 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Card Balance in Wallet (optional)
          <input inputMode="decimal" placeholder="e.g. 1,234.56" value={balance}
            onChange={e => setBalance(e.target.value)}
            className="text-[12px] px-2.5 py-1.5 rounded-lg w-40"
            style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)', color: 'var(--text-primary)' }} />
        </label>
      </div>

      {busy === 'preview' && <div className="text-[11.5px] mt-3" style={{ color: 'var(--text-muted)' }}>Reading the file…</div>}

      {error && (
        <div className="rounded-lg p-3 text-[12px] mt-3"
          style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)', color: '#f59e0b' }}>
          <AlertTriangle size={13} className="inline mr-1.5 -mt-0.5" />{error}
        </div>
      )}

      {result && (
        <div className="rounded-lg p-3 mt-3 text-[12px]"
          style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', color: 'var(--text-primary)' }}>
          {committed ? (
            <div className="flex items-center gap-1.5 font-semibold mb-1">
              <CheckCircle2 size={13} className="text-[var(--accent-cyan)]" />
              Imported {result.imported} new line{result.imported === 1 ? '' : 's'}
              {result.duplicateCount > 0 && <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>, skipped {result.duplicateCount} already here</span>}
            </div>
          ) : (
            <div className="font-semibold mb-1">
              {result.newCount} new line{result.newCount === 1 ? '' : 's'} to import
              {result.duplicateCount > 0 && <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>, {result.duplicateCount} already imported</span>}
            </div>
          )}
          <div style={{ color: 'var(--text-muted)' }}>
            {shortDate(result.periodStart)} – {shortDate(result.periodEnd)} · spend {money(result.summary.spend)} · payments {money(result.summary.payments)}
            {result.summary.installments > 0 && <> · installments {money(result.summary.installments)}</>}
            {result.summary.interestAndFees > 0 && <> · interest/fees {money(result.summary.interestAndFees)}</>}
          </div>
          {result.unreadable > 0 && (
            <div className="mt-1" style={{ color: '#f59e0b' }}>{result.unreadable} line{result.unreadable === 1 ? '' : 's'} couldn’t be read and will be left out.</div>
          )}
          {committed && result.balanceUpdated && result.balance !== null && (
            <div className="mt-1" style={{ color: 'var(--text-muted)' }}>Card balance set to {money(result.balance)} as of {shortDate(result.balanceAsOf)}.</div>
          )}
          {committed && result.balance === null && (
            <div className="mt-1" style={{ color: 'var(--text-muted)' }}>No balance given, so the card balance wasn’t changed.</div>
          )}

          {!committed && result.sample && result.sample.length > 0 && (
            <table className="w-full mt-2 text-[11px]">
              <tbody>
                {result.sample.map((t, i) => (
                  <tr key={i} style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                    <td className="py-1 pr-2 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{shortDate(t.date)}</td>
                    <td className="py-1 pr-2 truncate max-w-[180px]">{t.merchant}</td>
                    <td className="py-1 pr-2" style={{ color: 'var(--text-muted)' }}>{t.category}</td>
                    <td className="py-1 text-right whitespace-nowrap">{money(t.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {!committed && file && (
            <button
              onClick={() => send('commit', file, balance)}
              disabled={busy !== null || (result.newCount === 0 && !balance.trim())}
              className="mt-3 text-[11.5px] font-semibold px-3 py-1.5 rounded-lg"
              style={{
                background: 'rgba(var(--accent-rgb), 0.15)', color: 'var(--accent-cyan)',
                border: '1px solid rgba(var(--accent-rgb), 0.35)', cursor: busy ? 'wait' : 'pointer',
                opacity: result.newCount === 0 && !balance.trim() ? 0.5 : 1,
              }}>
              {busy === 'commit' ? 'Importing…' : result.newCount > 0 ? `Import ${result.newCount} line${result.newCount === 1 ? '' : 's'}` : 'Update balance only'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
