import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import '@/i18n'
import { mockApi } from '@/test/mockApi'

import { CallButton } from './CallButton'
import { setActiveCall, useActiveCall } from './store'

function Active() {
  const call = useActiveCall()
  return <output>{call ? `${call.title} ${call.url} ${call.token}` : 'none'}</output>
}

const renderButton = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CallButton conversationId="c1" title="Amina" />
      <Active />
    </QueryClientProvider>,
  )

afterEach(() => setActiveCall(null))

test('no button while calls are not set up', async () => {
  const fetch = mockApi({ 'GET /conversations/c1/call': { status: 200, body: { enabled: false, participants: [] } } })
  renderButton()
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('start a call: gets a pass and opens the call (LiveKit through this site)', async () => {
  mockApi({
    'GET /conversations/c1/call': { status: 200, body: { enabled: true, participants: [] } },
    'POST /conversations/c1/call/join': { status: 200, body: { url: '', token: 'tok' } },
  })
  renderButton()
  await userEvent.click(await screen.findByRole('button', { name: 'Appel vidéo' }))
  expect(await screen.findByText(`Amina ws://${location.host} tok`)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Appel vidéo' })).toBeDisabled() // already in it
})

test('a call in progress shows how many are in it; a failed join says so', async () => {
  mockApi({
    'GET /conversations/c1/call': { status: 200, body: { enabled: true, participants: [{ id: 'u1', name: 'Amina' }, { id: 'u2', name: 'Lucas' }] } },
    'POST /conversations/c1/call/join': { status: 503 },
  })
  renderButton()
  const join = await screen.findByRole('button', { name: "Rejoindre l'appel (2)" })
  expect(join).toHaveAttribute('title', 'Amina, Lucas')
  await userEvent.click(join)
  expect(await screen.findByRole('alert')).toHaveTextContent("Impossible de rejoindre l'appel.")
  expect(screen.getByText('none')).toBeInTheDocument()
})
