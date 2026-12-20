import { useQueryClient } from '@tanstack/react-query'
import { Loader2, Video } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import { callKey, fetchCallPass, useCallState } from './api'
import { setActiveCall, useActiveCall } from './store'

/** Start or join the conversation's video call. Hidden when calls are not set up. */
export function CallButton({ conversationId, title }: { conversationId: string; title: string }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const state = useCallState(conversationId).data
  const active = useActiveCall()
  const [joining, setJoining] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!state?.enabled) return null

  const inThisCall = active?.conversationId === conversationId
  const running = state.participants.length > 0 && !inThisCall
  const join = async () => {
    setJoining(true)
    setFailed(false)
    try {
      setActiveCall({ conversationId, title, ...(await fetchCallPass(conversationId)) })
      void qc.invalidateQueries({ queryKey: callKey(conversationId) })
    } catch {
      setFailed(true)
    } finally {
      setJoining(false)
    }
  }
  return (
    <span className="flex items-center gap-2">
      {failed && <span role="alert" className="text-xs text-danger">{t('calls.failed')}</span>}
      <Button variant={running ? 'default' : 'ghost'} onClick={() => void join()} disabled={joining || inThisCall}
        title={running ? state.participants.map((p) => p.name).join(', ') : undefined}>
        {joining ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Video className="size-4" aria-hidden />}
        <span className={running ? '' : 'hidden sm:inline'}>
          {running ? t('calls.join', { count: state.participants.length }) : t('calls.start')}
        </span>
        {running && <span className="size-2 animate-pulse bg-[#00D2FF]" aria-hidden />}
      </Button>
    </span>
  )
}
