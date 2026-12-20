import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

export interface CallState {
  enabled: boolean
  participants: { id: string; name: string }[]
}

export const callKey = (conversationId: string) => ['call', conversationId] as const

/** Whether calls are set up, and who is in this conversation's call (checked every 20 s). */
export function useCallState(conversationId: string) {
  return useQuery({
    queryKey: callKey(conversationId),
    queryFn: () => api<CallState>(`/conversations/${conversationId}/call`),
    refetchInterval: (q) => (q.state.data?.enabled === false ? false : 20_000),
  })
}

/** A pass to join the call. Starting a call alerts the other members. */
export async function fetchCallPass(conversationId: string) {
  const pass = await api<{ url: string; token: string }>(`/conversations/${conversationId}/call/join`, { method: 'POST' })
  // Empty url: LiveKit is reached through this site (/rtc).
  const url = pass.url || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
  return { url, token: pass.token }
}
