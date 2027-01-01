// ───────────────────────────────────────────────────────────────────────────
// Quick add — "type your day in one sentence". Turns a line like
//   "pay Amex $1,200 Friday 3pm !"
// into an action_items row: title "Pay Amex", due Friday, amount 1200,
// priority red, category finance, time "3:00 PM". Pure: the dashboard shows
// the parse as chips before anything is saved.
//
// action_items has no time column, so a time rides in `detail` as
// "at 3:00 PM" (see itemTime below). Dates are YYYY-MM-DD in Brandon's day.
// ───────────────────────────────────────────────────────────────────────────

import { shiftDay } from '../health/dates'

export type QuickPriority = 'red' | 'amber' | 'blue'

export interface QuickAdd {
  title: string
  dueDate: string | null
  /** "6:30 PM", or null when no time was typed. */
  time: string | null
  amount: number | null
  priority: QuickPriority
  category: string
}

const WEEKDAY_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

const CATEGORY_WORDS: [string, RegExp][] = [
  ['tax', /\b(tax|taxes|irs|1099|w-?2|cpa)\b/i],
  ['heloc', /\bheloc\b/i],
  ['legal', /\b(lawyer|attorney|legal|court|estate|trust|will)\b/i],
  ['health', /\b(gym|doctor|dr\.?|dentist|lab|labs|workout|lift|sauna|walk|therapy|pharmacy|refill|physical)\b/i],
  ['career', /\b(schwab|kimberly|interview|resume|linkedin|recruiter|work|meeting|deck|proposal)\b/i],
  ['finance', /\b(pay|bill|bills|bank|amex|chase|citi|bofa|card|loan|mortgage|transfer|budget|refund|invoice|insurance|plaid|statement)\b/i],
]

/** The regex has already checked the word is a weekday or its short form. */
function weekdayIndex(word: string): number {
  return WEEKDAY_SHORT.indexOf(word.toLowerCase().slice(0, 3))
}

function dowOf(iso: string): number {
  return new Date(`${iso}T12:00:00Z`).getUTCDay()
}

/**
 * Next date (after today) that falls on `dow`. "next Friday" means the one in
 * the coming week: said on a Thursday, "next Tuesday" is five days out, but
 * said on a Monday, "next Friday" skips this week's Friday.
 */
function nextWeekday(today: string, dow: number, next: boolean): string {
  const todayDow = dowOf(today)
  let diff = (dow - todayDow + 7) % 7
  if (diff === 0) diff = 7
  if (next && todayDow + diff <= 6) diff += 7
  return shiftDay(today, diff)
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}

/** A month/day that has already passed this year rolls to next year. */
function monthDay(today: string, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  let year = Number(today.slice(0, 4))
  let iso = `${year}-${pad(month)}-${pad(day)}`
  // Reject impossible dates like Feb 30.
  const check = new Date(`${iso}T12:00:00Z`)
  if (check.getUTCMonth() + 1 !== month) return null
  if (iso < today) {
    year++
    iso = `${year}-${pad(month)}-${pad(day)}`
  }
  return iso
}

function fmtTime(h: number, m: number): string {
  const ampm = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${pad(m)} ${ampm}`
}

export function parseQuickAdd(input: string, today: string): QuickAdd {
  let text = ` ${input.trim().replace(/\s+/g, ' ')} `
  // Typed with `as` so closures below can set them without narrowing to null.
  let dueDate = null as string | null
  let time = null as string | null
  let amount = null as number | null
  let priority = 'amber' as QuickPriority

  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean | void) => {
    const m = text.match(re)
    if (!m) return
    if (fn(m) === false) return
    text = text.replace(m[0], ' ')
  }

  // Priority: a "!" or the word urgent/asap.
  take(/\s(!+|urgent|asap)(?=\s)/i, () => { priority = 'red' })
  take(/\s(low priority|someday)(?=\s)/i, () => { priority = 'blue' })

  // Amount: $1,200 or $45.50
  take(/\s\$(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?=[\s.,!?])/, m => {
    amount = Number(m[1].replace(/,/g, '')) + (m[2] ? Number(`0.${m[2]}`) : 0)
  })

  // Time: "at 6:30", "6:30pm", "6pm", "at 6 pm", "noon"
  take(/\s(?:at\s)?(noon|midnight)(?=\s)/i, m => {
    time = m[1].toLowerCase() === 'noon' ? fmtTime(12, 0) : fmtTime(0, 0)
  })
  if (!time) {
    take(/\s(?:at\s)?(\d{1,2})(?::(\d{2}))?\s?(am|pm|a\.m\.|p\.m\.)(?=[\s.,!?])/i, m => {
      const raw = Number(m[1])
      const min = m[2] ? Number(m[2]) : 0
      if (raw < 1 || raw > 12 || min > 59) return false
      let h = raw % 12
      if (m[3].toLowerCase().startsWith('p')) h += 12
      time = fmtTime(h, min)
    })
  }
  if (!time) {
    // "at 6:30" with no am/pm: 1-7 reads as PM (afternoon), 8-11 as AM.
    take(/\sat\s(\d{1,2}):(\d{2})(?=[\s.,!?])/i, m => {
      let h = Number(m[1])
      const min = Number(m[2])
      if (h > 23 || min > 59) return false
      if (h >= 1 && h <= 7) h += 12
      time = fmtTime(h, min)
    })
  }

  // Dates
  take(/\s(today|tonight)(?=[\s.,!?])/i, () => { dueDate = today })
  if (!dueDate) take(/\s(tomorrow|tmrw|tmr)(?=[\s.,!?])/i, () => { dueDate = shiftDay(today, 1) })
  if (!dueDate) take(/\sin\s(\d{1,2})\s(days?|weeks?)(?=[\s.,!?])/i, m => {
    dueDate = shiftDay(today, Number(m[1]) * (m[2].toLowerCase().startsWith('w') ? 7 : 1))
  })
  if (!dueDate) take(/\snext\sweek(?=[\s.,!?])/i, () => { dueDate = nextWeekday(today, 1, false) })
  if (!dueDate) take(/\s(?:(next|this|on)\s)?(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)(?=[\s.,!?])/i, m => {
    const dow = weekdayIndex(m[2])
    if (dow < 0) return false
    dueDate = nextWeekday(today, dow, (m[1] ?? '').toLowerCase() === 'next')
  })
  if (!dueDate) take(/\s(?:on\s)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s(\d{1,2})(?:st|nd|rd|th)?(?=[\s.,!?])/i, m => {
    const d = monthDay(today, MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1, Number(m[2]))
    if (!d) return false
    dueDate = d
  })
  if (!dueDate) take(/\s(?:on\s)?(\d{1,2})\/(\d{1,2})(?=[\s.,!?])/, m => {
    const d = monthDay(today, Number(m[1]), Number(m[2]))
    if (!d) return false
    dueDate = d
  })
  // A time with no date means today.
  if (time && !dueDate) dueDate = today

  // Leftover words are the title; trim stray connectors at the edges.
  let title = text.replace(/\s+/g, ' ').trim()
    .replace(/^(by|on|at|for|due)\s+/i, '')
    .replace(/\s+(by|on|at|for|due)$/i, '')
    .replace(/[\s,.;:-]+$/, '')
  title = title ? title.charAt(0).toUpperCase() + title.slice(1) : ''

  const haystack = input.toLowerCase()
  const category = CATEGORY_WORDS.find(([, re]) => re.test(haystack))?.[0] ?? (amount != null ? 'finance' : 'personal')

  return { title, dueDate, time, amount, priority, category }
}

/** Body for POST /api/finance/actions. */
export function quickAddPayload(q: QuickAdd) {
  return {
    title: q.title,
    detail: q.time ? `at ${q.time}` : '',
    priority: q.priority,
    due_date: q.dueDate,
    amount: q.amount,
    category: q.category,
  }
}

/** The time a quick add stored in `detail`, as minutes after midnight, with its label. */
export function itemTime(detail: string | null | undefined): { label: string; minutes: number } | null {
  const m = (detail ?? '').match(/^at (\d{1,2}):(\d{2}) (AM|PM)\b/)
  if (!m) return null
  let h = Number(m[1]) % 12
  if (m[3] === 'PM') h += 12
  return { label: `${m[1]}:${m[2]} ${m[3]}`, minutes: h * 60 + Number(m[2]) }
}

/** Chip text for a parsed date: "Today", "Tomorrow", "Fri", "Jan 9". */
export function dateChip(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === shiftDay(today, 1)) return 'Tomorrow'
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000)
  const d = new Date(`${date}T12:00:00Z`)
  if (days > 0 && days < 7) return d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}
