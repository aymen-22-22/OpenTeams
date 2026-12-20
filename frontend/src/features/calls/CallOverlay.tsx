import { lazy, Suspense } from 'react'

import { useActiveCall } from './store'

// The call screen and LiveKit load only when someone joins a call.
const CallView = lazy(() => import('./CallView').then((m) => ({ default: m.CallView })))

export function CallOverlay() {
  const call = useActiveCall()
  if (!call) return null
  return (
    <Suspense fallback={<div className="theme-nav fixed inset-0 z-50" />}>
      <CallView key={call.token} call={call} />
    </Suspense>
  )
}
