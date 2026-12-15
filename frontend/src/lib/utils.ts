import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function dateLabel(value: string | null | undefined, full = false) {
  if (!value) return '—'
  return new Intl.DateTimeFormat(undefined, full
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' }).format(new Date(value))
}

export const lineItems = (value: string) => value.split('\n').map((item) => item.trim()).filter(Boolean)

export function localDateBoundary(value: string, nextDay = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const date = new Date(`${value}T00:00:00`)
  if (nextDay) date.setDate(date.getDate() + 1)
  return Number.isNaN(date.valueOf()) ? undefined : date.toISOString()
}

export function excerpt(value: string) {
  return value.replace(/\s+/g, ' ').trim().slice(0, 220)
}

export function readPreference<T extends string>(key: string, choices: readonly T[], fallback: T): T {
  try {
    const stored = localStorage.getItem(`memvault.${key}`)
    return choices.find((value) => value === stored) ?? fallback
  } catch {
    return fallback
  }
}

export function writePreference(key: string, value: string) {
  try {
    localStorage.setItem(`memvault.${key}`, value)
  } catch {
    // The preference still applies in the current page.
  }
}
