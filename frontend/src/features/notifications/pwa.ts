/** Installing the app (Android, desktop Chrome/Edge) and how it was opened. */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let installEvent: InstallPromptEvent | null = null
const listeners = new Set<() => void>()

/** Keep the browser's install offer for our own button (call once, at start-up). */
export function captureInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    installEvent = e as InstallPromptEvent
    listeners.forEach((l) => l())
  })
  window.addEventListener('appinstalled', () => {
    installEvent = null
    listeners.forEach((l) => l())
  })
}

export const canInstall = () => installEvent !== null

export function onInstallChange(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export async function install() {
  if (!installEvent) return
  await installEvent.prompt()
  await installEvent.userChoice
  installEvent = null
  listeners.forEach((l) => l())
}

/** Opened from the home screen / as an installed app (not in a browser tab). */
export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

/** iPhone or iPad (iPadOS reports itself as a Mac with a touch screen). */
export function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** Unread count on the app icon (installed app on iPhone 16.4+ and Android). */
export function setIconBadge(count: number) {
  const nav = navigator as { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  const done = count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.()
  done?.catch(() => undefined)
}
