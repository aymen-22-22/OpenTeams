import { useSyncExternalStore } from 'react'

/** The call this browser is in (one at a time). */
export interface ActiveCall {
  conversationId: string
  title: string
  url: string
  token: string
}

let current: ActiveCall | null = null
const listeners = new Set<() => void>()

export function setActiveCall(call: ActiveCall | null) {
  current = call
  listeners.forEach((l) => l())
}

export function useActiveCall() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l) },
    () => current,
  )
}
