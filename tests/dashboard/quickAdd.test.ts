// Dashboard quick add: one sentence → action_items row.
import { describe, expect, it } from 'vitest'
import { dateChip, itemTime, parseQuickAdd, quickAddPayload } from '@/lib/dashboard/quickAdd'

const TODAY = '2026-12-31' // a Thursday

describe('parseQuickAdd', () => {
  it('reads a time with no am/pm as afternoon and dates it today', () => {
    expect(parseQuickAdd('call Mike at 6:30', TODAY)).toMatchObject({
      title: 'Call Mike', dueDate: TODAY, time: '6:30 PM', amount: null, priority: 'amber', category: 'personal',
    })
  })

  it('pulls amount, weekday, time and urgency out of the title', () => {
    expect(parseQuickAdd('pay Amex $1,200 Friday 3pm !', TODAY)).toMatchObject({
      title: 'Pay Amex', dueDate: '2027-01-01', time: '3:00 PM', amount: 1200, priority: 'red', category: 'finance',
    })
  })

  it('handles tomorrow, month names, slashes, noon and relative days', () => {
    expect(parseQuickAdd('gym tomorrow 7am', TODAY)).toMatchObject({ title: 'Gym', dueDate: '2027-01-01', time: '7:00 AM', category: 'health' })
    expect(parseQuickAdd('dentist Jan 14 at 2pm', TODAY)).toMatchObject({ title: 'Dentist', dueDate: '2027-01-14', time: '2:00 PM' })
    expect(parseQuickAdd('lunch with Dad 1/5 noon', TODAY)).toMatchObject({ title: 'Lunch with Dad', dueDate: '2027-01-05', time: '12:00 PM' })
    expect(parseQuickAdd('file taxes in 2 weeks', TODAY)).toMatchObject({ title: 'File taxes', dueDate: '2027-01-14', category: 'tax' })
    expect(parseQuickAdd('call the bank on mon $45.50', TODAY)).toMatchObject({ title: 'Call the bank', dueDate: '2027-01-04', amount: 45.5 })
  })

  it('takes "next Tuesday" as the coming week, and skips this week only when it is still ahead', () => {
    expect(parseQuickAdd('renew passport next tue', TODAY).dueDate).toBe('2027-01-05')
    // Said on Monday Jan 4: this Friday is Jan 8, next Friday is Jan 15.
    expect(parseQuickAdd('review deck friday', '2027-01-04').dueDate).toBe('2027-01-08')
    expect(parseQuickAdd('review deck next friday', '2027-01-04').dueDate).toBe('2027-01-15')
  })

  it('rolls a month/day that has passed into next year and rejects impossible dates', () => {
    expect(parseQuickAdd('renew lease Dec 1', TODAY).dueDate).toBe('2027-12-01')
    expect(parseQuickAdd('something 2/30', TODAY)).toMatchObject({ dueDate: null, title: 'Something 2/30' })
  })

  it('leaves a plain sentence undated', () => {
    expect(parseQuickAdd('send proposal', TODAY)).toMatchObject({ title: 'Send proposal', dueDate: null, time: null, category: 'career' })
  })
})

describe('quickAddPayload + itemTime', () => {
  it('stores the time in detail and reads it back', () => {
    const body = quickAddPayload(parseQuickAdd('call Mike at 6:30', TODAY))
    expect(body).toEqual({ title: 'Call Mike', detail: 'at 6:30 PM', priority: 'amber', due_date: TODAY, amount: null, category: 'personal' })
    expect(itemTime(body.detail)).toEqual({ label: '6:30 PM', minutes: 18 * 60 + 30 })
    expect(itemTime('12:00 AM call')).toBeNull()
    expect(itemTime('at 12:15 AM')).toEqual({ label: '12:15 AM', minutes: 15 })
  })
})

describe('dateChip', () => {
  it('names nearby days and dates further out', () => {
    expect(dateChip(TODAY, TODAY)).toBe('Today')
    expect(dateChip('2027-01-01', TODAY)).toBe('Tomorrow')
    expect(dateChip('2027-01-03', TODAY)).toBe('Sun')
    expect(dateChip('2027-01-14', TODAY)).toBe('Jan 14')
  })
})
