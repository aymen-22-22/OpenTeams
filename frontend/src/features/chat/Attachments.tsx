import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { ChatFile } from '@/features/files/api'
import { FileIcon } from '@/features/files/FileIcon'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

const PICTURES = /\.(png|jpe?g|gif|webp)$/i
const LINK_MS = 4 * 60_000 // signed links live 5 minutes; refresh a little before

function useInlineUrl(file: ChatFile) {
  return useQuery({
    queryKey: ['inline-url', file.id, file.current_version],
    // The version sent with the message (current_version is that version for attachments)
    queryFn: () => api<{ url: string }>(`/files/${file.id}/download-url?inline=true&version=${file.current_version}`).then((r) => r.url),
    staleTime: LINK_MS,
    gcTime: LINK_MS,
  })
}

function Picture({ file, single }: { file: ChatFile; single: boolean }) {
  const { t } = useTranslation()
  const url = useInlineUrl(file)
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

/** Files sent with a message: pictures as thumbnails, other files as type icons (name on hover). */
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
        <div className={cn('flex flex-wrap gap-1.5', align === 'end' && 'justify-end')}>
          {others.map((f) => <FileIcon key={`${f.id}-${f.current_version}`} file={f} version={f.current_version} />)}
        </div>
      )}
    </div>
  )
}
