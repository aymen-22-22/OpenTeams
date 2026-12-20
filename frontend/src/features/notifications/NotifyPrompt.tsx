import { BellRing, Download, Share, X } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import { usePushState, useTogglePush } from './push'
import { canInstall, install, isIos, isStandalone, onInstallChange } from './pwa'

const SNOOZE_KEY = 'notify-prompt-snoozed'
const SNOOZE_MS = 14 * 24 * 3600_000

function snoozed() {
  try {
    return Date.now() - Number(localStorage.getItem(SNOOZE_KEY) ?? 0) < SNOOZE_MS
  } catch {
    return false
  }
}

/**
 * A small card offering what this device needs to get alerts: turn notifications on,
 * install the app (Android, computers), or on iPhone add it to the home screen first.
 */
export function NotifyPrompt() {
  const { t } = useTranslation()
  const push = usePushState().data
  const toggle = useTogglePush()
  const installable = useSyncExternalStore(onInstallChange, canInstall)
  const [hidden, setHidden] = useState(snoozed)
  const [iphoneGuide] = useState(() => isIos() && !isStandalone())

  const state = push?.state
  const offerPush = state === 'off'
  const offerIphone = state === 'unsupported' && iphoneGuide
  if (hidden || toggle.isPending || !(offerPush || offerIphone || (installable && state !== 'unavailable'))) return null

  const later = () => {
    try { localStorage.setItem(SNOOZE_KEY, String(Date.now())) } catch { /* private mode */ }
    setHidden(true)
  }
  return (
    <aside aria-label={t('notifyPrompt.label')}
      className="fixed inset-x-4 bottom-20 z-40 mx-auto flex max-w-sm animate-fade-up flex-col gap-3 border border-border bg-background p-4 shadow-lg md:inset-x-auto md:end-6 md:bottom-6">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center bg-accent text-accent-foreground"><BellRing className="size-5" aria-hidden /></span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="font-heading text-sm font-bold">{t('notifyPrompt.title')}</p>
          <p className="text-[13px] text-muted-foreground">
            {offerIphone ? t('notifyPrompt.iphone') : t('notifyPrompt.text')}
          </p>
          {offerIphone && (
            <ol className="mt-1 flex list-decimal flex-col gap-1 ps-4 text-[13px]">
              <li>{t('notifyPrompt.iphoneStep1')} <Share className="inline size-4 align-text-bottom text-accent" aria-label={t('notifyPrompt.shareIcon')} /></li>
              <li>{t('notifyPrompt.iphoneStep2')}</li>
              <li>{t('notifyPrompt.iphoneStep3')}</li>
            </ol>
          )}
          {toggle.isError && <p role="alert" className="text-[13px] text-danger">{t('push.failed')}</p>}
        </div>
        <Button variant="ghost" size="icon" onClick={later} aria-label={t('notifyPrompt.close')}><X className="size-4" aria-hidden /></Button>
      </div>
      {!offerIphone && <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={later}>{t('notifyPrompt.later')}</Button>
        {installable && (
          <Button variant={offerPush ? 'outline' : 'default'} onClick={() => void install()}>
            <Download className="size-4" aria-hidden />{t('notifyPrompt.install')}
          </Button>
        )}
        {offerPush && push?.publicKey && (
          <Button onClick={() => toggle.mutate({ on: true, publicKey: push.publicKey! })}>
            <BellRing className="size-4" aria-hidden />{t('notifyPrompt.enable')}
          </Button>
        )}
      </div>}
    </aside>
  )
}
