import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Direction of a text from its first strong character (like dir="auto", but for a chosen part). */
export function textDirection(text: string): 'rtl' | 'ltr' {
  const first = text.match(/[A-Za-zÀ-ɏ֐-ࣿ]/)?.[0] ?? ''
  return /[֐-ࣿ]/.test(first) ? 'rtl' : 'ltr'
}

/** "12 ko" / "12 kB" / "١٢ ك.ب", in the user's language. */
export function formatSize(bytes: number, lang: string) {
  const [value, unit] = bytes < 1024 * 1024 ? [Math.max(1, Math.round(bytes / 1024)), 'kilobyte'] : [bytes / 1024 / 1024, 'megabyte']
  return new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 1 }).format(value)
}
