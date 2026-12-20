import { QueryClient } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { App } from '@/app/App'
import i18n from '@/i18n'
import { LOGGED_IN, message, mockApi, openChat } from '@/test/mockApi'

const renderApp = () => render(<App client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} />)

/** Fake upload: stores allowed files, refuses .exe like the server does. */
class FakeXHR {
  static sent: string[] = []
  headers: Record<string, string> = {}
  status = 0
  responseText = ''
  withCredentials = false
  upload = { onprogress: null as ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  open() {}
  setRequestHeader(name: string, value: string) { this.headers[name] = value }
  send() {
    const name = decodeURIComponent(this.headers['X-File-Name'])
    FakeXHR.sent.push(name)
    this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 })
    setTimeout(() => {
      const refused = name.endsWith('.exe')
      this.status = refused ? 415 : 201
      this.responseText = JSON.stringify(refused
        ? { error: { code: 'type_not_allowed', message: '' } }
        : { id: 'f9', conversation_id: 'c1', name, kind: 'pdf', size: 3, current_version: 1, updated_at: '2026-01-05T09:00:00Z' })
      this.onload?.()
    })
  }
}

const sentBodies = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls
    .filter(([url, init]) => String(url).endsWith('/c1/messages') && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init!.body)))

beforeEach(async () => {
  await i18n.changeLanguage('fr')
  document.cookie = 'csrf_token=test-token'
  FakeXHR.sent = []
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
})

afterEach(() => vi.unstubAllGlobals())

const ROUTES = { ...LOGGED_IN, 'POST /conversations/c1/messages': { status: 201, body: message(3, 'ok', 'me') } }

test('attach files with the paperclip: uploaded on send, attached to the message', async () => {
  const fetchMock = mockApi(ROUTES)
  renderApp()
  await openChat()
  const pdf = new File(['abc'], 'devis.pdf', { type: 'application/pdf' })
  await userEvent.upload(screen.getByLabelText('Joindre des fichiers', { selector: 'input' }), pdf)
  const chips = screen.getByRole('list', { name: 'Fichiers à envoyer' })
  expect(within(chips).getByText('devis.pdf')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Envoyer' })).toBeEnabled() // a file alone can be sent
  await userEvent.type(screen.getByLabelText('Écrire un message…'), 'Voici le devis{Enter}')
  await waitFor(() => expect(sentBodies(fetchMock)).toEqual([{ body: 'Voici le devis', file_ids: ['f9'], reply_to_id: null }]))
  expect(FakeXHR.sent).toEqual(['devis.pdf'])
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Fichiers à envoyer' })).not.toBeInTheDocument())
})

test('a refused file stays with its error; the others are sent', async () => {
  const fetchMock = mockApi(ROUTES)
  renderApp()
  await openChat()
  await userEvent.upload(screen.getByLabelText('Joindre des fichiers', { selector: 'input' }), [
    new File(['a'], 'plan.pdf'),
    new File(['MZ'], 'setup.exe'),
  ])
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
  await waitFor(() => expect(sentBodies(fetchMock)).toEqual([{ body: '', file_ids: ['f9'], reply_to_id: null }]))
  const chips = await screen.findByRole('list', { name: 'Fichiers à envoyer' })
  expect(within(chips).getByText('Type de fichier non autorisé.')).toBeInTheDocument()
  await userEvent.click(within(chips).getByRole('button', { name: 'Retirer setup.exe' }))
  expect(screen.queryByRole('list', { name: 'Fichiers à envoyer' })).not.toBeInTheDocument()
})

test('files can be pasted or dropped into the chat', async () => {
  mockApi(ROUTES)
  renderApp()
  await openChat()
  const box = screen.getByLabelText('Écrire un message…')
  fireEvent.paste(box, { clipboardData: { files: [new File(['png'], 'capture.png', { type: 'image/png' })] } })
  expect(await screen.findByText('capture.png')).toBeInTheDocument()

  const chat = box.closest('form')!.parentElement!
  fireEvent.dragOver(chat, { dataTransfer: { types: ['Files'], files: [] } })
  expect(screen.getByText('Déposez les fichiers pour les joindre')).toBeInTheDocument()
  fireEvent.drop(chat, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'notes.txt')] } })
  expect(await screen.findByText('notes.txt')).toBeInTheDocument()
  expect(screen.queryByText('Déposez les fichiers pour les joindre')).not.toBeInTheDocument()
})

test('the keyboard hint is shown under the box', async () => {
  mockApi(ROUTES)
  renderApp()
  await openChat()
  expect(screen.getByText('Entrée pour envoyer · Maj+Entrée pour aller à la ligne')).toBeInTheDocument()
})

test('files sent with a message: pictures as thumbnails, documents as cards (PDF with its first page)', async () => {
  const pic = { id: 'p1', conversation_id: 'c1', name: 'photo.png', kind: 'image', size: 10, current_version: 1, updated_at: '2026-01-05T09:00:00Z' }
  const doc = { ...pic, id: 'd1', name: 'devis.pdf', kind: 'pdf', size: 250 * 1024 }
  const sheet = { ...pic, id: 's1', name: 'budget.xlsx', kind: 'spreadsheet', size: 3 * 1024 * 1024 }
  mockApi({
    ...ROUTES,
    'GET /conversations/c1/messages': { status: 200, body: { items: [message(1, '', 'u1', { files: [pic, doc, sheet] })], next_cursor: null } },
    'GET /files/p1/download-url?inline=true&version=1': { status: 200, body: { url: '/api/v1/files/download?token=abc', expires_in: 300 } },
    'GET /files/d1/download-url?preview=true&version=1': { status: 200, body: { url: '/api/v1/files/download?token=pdf', expires_in: 300 } },
  })
  renderApp()
  await openChat()
  const group = await screen.findByRole('group', { name: 'Pièces jointes' })
  const picture = await within(group).findByRole('img', { name: 'photo.png' })
  expect(picture).toHaveAttribute('src', '/api/v1/files/download?token=abc')
  expect(within(group).getByRole('link', { name: "Ouvrir l'image photo.png" })).toHaveAttribute('target', '_blank')
  const pdf = within(group).getByRole('button', { name: 'Télécharger devis.pdf' })
  expect(pdf).toHaveTextContent('devis.pdf')
  expect(pdf).toHaveTextContent(/PDF · 250\s?ko/)
  await waitFor(() => expect(pdf.querySelector('img')).toHaveAttribute('src', '/api/v1/files/download?token=pdf'))
  const xlsx = within(group).getByRole('button', { name: 'Télécharger budget.xlsx' })
  expect(xlsx).toHaveTextContent(/XLSX · 3\s?Mo/)
  expect(xlsx.querySelector('img')).toBeNull() // only PDFs have a preview
})
