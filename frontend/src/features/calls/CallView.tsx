import '@livekit/components-styles'

import {
  CarouselLayout,
  DisconnectButton,
  FocusLayout,
  FocusLayoutContainer,
  GridLayout,
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  TrackToggle,
  useConnectionState,
  useParticipants,
  useTracks,
} from '@livekit/components-react'
import { useQueryClient } from '@tanstack/react-query'
import { ConnectionState, ScreenSharePresets, Track, VideoPresets, type RoomOptions } from 'livekit-client'
import { PhoneOff, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { BrandMark } from '@/features/shell/Logo'

import { callKey } from './api'
import { setActiveCall, type ActiveCall } from './store'

/** High quality with good connections, and each viewer gets the layer their link can carry. */
const OPTIONS: RoomOptions = {
  adaptiveStream: true, // receive only the size each tile needs
  dynacast: true, // stop sending layers nobody watches
  videoCaptureDefaults: { resolution: VideoPresets.h1080.resolution },
  publishDefaults: {
    videoCodec: 'vp9', // better picture per bit; falls back to VP8 for older browsers
    simulcast: true,
    screenShareEncoding: ScreenSharePresets.h1080fps30.encoding,
  },
}

function Stage() {
  const { t } = useTranslation()
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  )
  const people = useParticipants()
  const screen = tracks.find((tr) => tr.source === Track.Source.ScreenShare)
  return (
    <div className="relative min-h-0 flex-1 p-2">
      {screen ? (
        <FocusLayoutContainer className="h-full">
          <CarouselLayout tracks={tracks.filter((tr) => tr !== screen)}><ParticipantTile /></CarouselLayout>
          <FocusLayout trackRef={screen} />
        </FocusLayoutContainer>
      ) : (
        <GridLayout tracks={tracks} className="h-full"><ParticipantTile /></GridLayout>
      )}
      {people.length === 1 && (
        <p className="pointer-events-none absolute inset-x-0 bottom-6 mx-auto w-fit max-w-[90%] bg-black/60 px-4 py-2 text-center text-sm text-white">
          {t('calls.alone')}
        </p>
      )}
    </div>
  )
}

/** Says so (in the user's language) while the connection is being restored. */
function Reconnecting() {
  const { t } = useTranslation()
  const state = useConnectionState()
  if (state !== ConnectionState.Reconnecting && state !== ConnectionState.SignalReconnecting) return null
  return <p role="status" className="absolute inset-x-0 top-16 mx-auto w-fit bg-black/60 px-4 py-2 text-sm text-white">{t('calls.reconnecting')}</p>
}

/** Full-screen call: video grid (screen share in focus), microphone, camera, screen and leave. */
export function CallView({ call }: { call: ActiveCall }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [failed, setFailed] = useState(false)
  const connected = useRef(false)
  const leave = () => {
    setActiveCall(null)
    void qc.invalidateQueries({ queryKey: callKey(call.conversationId) })
  }
  // Leaving closes the screen; failing to connect keeps it open with the reason.
  const onDisconnected = () => (connected.current ? leave() : setFailed(true))
  const control = 'lk-button min-h-11'
  return (
    <div role="dialog" aria-modal="true" aria-label={t('calls.title', { name: call.title })}
      className="call-screen theme-nav fixed inset-0 z-50 flex flex-col" data-lk-theme="default">
      <LiveKitRoom serverUrl={call.url} token={call.token} connect video audio options={OPTIONS}
        onConnected={() => { connected.current = true }} onDisconnected={onDisconnected}
        onError={() => setFailed(true)} className="flex min-h-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 px-4">
          <BrandMark className="size-6 text-white" />
          <h2 dir="auto" className="truncate font-heading text-[15px] font-bold">{call.title}</h2>
        </header>
        {failed ? (
          <div role="alert" className="m-auto flex max-w-sm flex-col items-center gap-4 p-6 text-center">
            <p className="font-medium">{t('calls.failed')}</p>
            <p className="text-sm text-muted-foreground">{t('calls.failedHint')}</p>
            <Button onClick={leave}><X className="size-4" aria-hidden />{t('calls.close')}</Button>
          </div>
        ) : <Stage />}
        <nav hidden={failed} aria-label={t('calls.controls')} className="flex shrink-0 flex-wrap items-center justify-center gap-2 p-3">
          <TrackToggle source={Track.Source.Microphone} className={control}>{t('calls.mic')}</TrackToggle>
          <TrackToggle source={Track.Source.Camera} className={control}>{t('calls.camera')}</TrackToggle>
          <TrackToggle source={Track.Source.ScreenShare} className={`${control} hidden sm:inline-flex`}
            captureOptions={{ audio: true, resolution: VideoPresets.h1080.resolution }}>
            {t('calls.share')}
          </TrackToggle>
          <DisconnectButton className={`${control} lk-disconnect-button`}>
            <PhoneOff className="size-4" aria-hidden />{t('calls.leave')}
          </DisconnectButton>
        </nav>
        <RoomAudioRenderer />
        <Reconnecting />
      </LiveKitRoom>
    </div>
  )
}
