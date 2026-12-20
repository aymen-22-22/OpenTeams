import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

/** SDG mark: a square frame in the current text colour with the cobalt square at its corner. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 84 84" className={className} aria-hidden>
      <path fill="currentColor" fillRule="evenodd" d="M0 0 H72 V48 H48 V72 H0 Z M24 24 H48 V48 H24 Z" />
      <rect x="60" y="60" width="24" height="24" fill="#0066FF" />
    </svg>
  )
}

/** Brand mark and product name. */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { t } = useTranslation()
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <BrandMark className="size-7 shrink-0 text-foreground" />
      {!compact && <span className="font-heading text-[15px] font-bold tracking-tight">{t('app.name')}</span>}
    </span>
  )
}
