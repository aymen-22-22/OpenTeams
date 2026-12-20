import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { downloadFile, type ChatFile } from '@/features/files/api'
import { FILE_ICONS, FileIcon } from '@/features/files/FileIcon'
import { api } from '@/lib/api'
import { cn, formatSize } from '@/lib/utils'

const PICTURES = /\.(png|jpe?g|gif|webp)$/i
const LINK_MS = 4 * 60_000 // signed links live 5 minutes; refresh a little before

/** Signed link to show a picture (`inline`) or a PDF's first page (`preview`) in the chat. */
function useShownUrl(file: ChatFile, mode: 'inline' | 'preview') {
  return useQuery({
    queryKey: [`${mode}-url`, file.id, file.current_version],
    // The version sent with the message (current_version is that version for attachments)
    queryFn: () => api<{ url: string }>(`/files/${file.id}/download-url?${mode}=true&version=${file.current_version}`).then((r) => r.url),
    staleTime: LINK_MS,
    gcTime: LINK_MS,
  })
}

function Picture({ file, single }: { file: ChatFile; single: boolean }) {
  const { t } = useTranslation()
  const url = useShownUrl(file, 'inline')
  const [failed, setFailed] = useState(false)
  if (failed) return <FileIcon file={file} version={file.current_version} />
  return (
    <a href={url.data} target="_blank" rel="noopener noreferrer" title={file.name}
      aria-label={t('chat.openPicture', { name: file.name })}
      onClick={(e) => { if (!url.data) e.preventDefault() }}
      className={cn('block overflow-hidden rounded-xl bg-muted ring-1 ring-border transition-transform hover:scale-[1.01]',
        single ? 'max-w-72' : 'size-28')}>
      {url.data ? (
        <img src={url.data} alt={file.name} loading="lazy" onError={() => { if (url.isStale) void url.refetch(); else setFailed(true) }}
          className={cn('block', single ? 'max-h-72 w-auto max-w-full' : 'size-full object-cover')} />
      ) : (
        <span className={cn('block animate-shimmer bg-muted', single ? 'h-40 w-56' : 'size-full')} />
      )}
    </a>
  )
}

/** Top of a PDF's first page; nothing when the file has no preview (broken, too large). */
function PdfPage({ file }: { file: ChatFile }) {
  const url = useShownUrl(file, 'preview')
  const [failed, setFailed] = useState(false)
  if (failed || url.isError) return null
  return (
    <span className="block h-40 overflow-hidden border-b border-border bg-white">
      {url.data
        ? <img src={url.data} alt="" loading="lazy" className="block w-full" onError={() => { if (url.isStale) void url.refetch(); else setFailed(true) }} />
        : <span className="block size-full animate-shimmer bg-muted" />}
    </span>
  )
}

/** A sent document: first page for PDFs, then type icon, name, type and size. Click to download. */
function FileCard({ file }: { file: ChatFile }) {
  const { t, i18n } = useTranslation()
  const { Icon, color } = FILE_ICONS[file.kind]
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toUpperCase() : ''
  return (
    <button type="button" title={file.name} aria-label={t('chat.openFile', { name: file.name })}
      onClick={() => void downloadFile(file.id, file.current_version)}
      className="flex w-64 max-w-full flex-col overflow-hidden rounded-xl bg-background text-start ring-1 ring-border transition-shadow duration-150 hover:shadow-md">
      {file.kind === 'pdf' && <PdfPage file={file} />}
      <span className="flex items-center gap-3 p-2.5">
        <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', color)}><Icon className="size-5" aria-hidden /></span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium" dir="auto">{file.name}</span>
          <span className="text-xs text-muted-foreground">{[ext, formatSize(file.size, i18n.language)].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
    </button>
  )
}

/** Files sent with a message: pictures as thumbnails, documents as cards. */
export function Attachments({ files, align }: { files: ChatFile[]; align: 'start' | 'end' }) {
  const { t } = useTranslation()
  const pictures = files.filter((f) => PICTURES.test(f.name))
  const others = files.filter((f) => !PICTURES.test(f.name))
  return (
    <div aria-label={t('chat.sentFiles')} role="group" className={cn('flex flex-col gap-1.5', align === 'end' ? 'items-end' : 'items-start')}>
      {pictures.length > 0 && (
        <div className={cn('flex flex-wrap gap-1.5', align === 'end' && 'justify-end')}>
          {pictures.map((f) => <Picture key={`${f.id}-${f.current_version}`} file={f} single={pictures.length === 1} />)}
        </div>
      )}
      {others.length > 0 && (
        <div className={cn('flex flex-col gap-1.5', align === 'end' ? 'items-end' : 'items-start')}>
          {others.map((f) => <FileCard key={`${f.id}-${f.current_version}`} file={f} />)}
        </div>
      )}
    </div>
  )
}
