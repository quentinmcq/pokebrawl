import { currentStreak, dayOf, EMPTY_DAILY_RECORD, type DailyRecord } from '../daily'
import { HOME_PATHS } from '../locale'
import { REMINDER_CACHE, REMINDER_MESSAGE_PATH, VAPID_PUBLIC_KEY, type ReminderMessage } from '../reminder'
import { LOCALE, TEXT } from './i18n'
import { playerId } from './ranking'
import { readStored, STORAGE_KEYS } from './storage'
import { track } from './track'

const REMINDER_ENDPOINT = `${import.meta.env.BASE_URL}api/reminder`

// The service worker only runs in production; Safari on iOS offers push once the app is on the home screen.
export const canRemind = () =>
  import.meta.env.PROD && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

const subscription = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription()

export async function isReminded() {
  return canRemind() && Notification.permission === 'granted' && (await subscription()) !== null
}

const bytesOfBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0))

/**
 * Leaves the notification's words where the service worker finds them, in the page's language, with the streak as
 * it stands: the service worker tells whether it is still alive on the day it shows the reminder.
 */
export async function writeReminderMessage() {
  const record = readStored<DailyRecord>(STORAGE_KEYS.daily, EMPTY_DAILY_RECORD)
  const streak = currentStreak(record, dayOf(new Date()))
  const message: ReminderMessage = {
    title: TEXT.reminderTitle,
    body: TEXT.reminderBody,
    streakBody: streak > 0 ? TEXT.reminderStreakBody(streak) : null,
    wonDay: record.lastWonDay,
    url: HOME_PATHS[LOCALE],
  }
  try {
    const cache = await caches.open(REMINDER_CACHE)
    await cache.put(REMINDER_MESSAGE_PATH, Response.json(message))
  } catch {
    // Without it, the service worker says the French default.
  }
}

/** Asks for the notifications, then hands the browser's push address to the server. */
export async function turnReminderOn(): Promise<'on' | 'blocked' | 'failed'> {
  if ((await Notification.requestPermission()) !== 'granted') return 'blocked'
  try {
    const { pushManager } = await navigator.serviceWorker.ready
    const pushSubscription =
      (await pushManager.getSubscription()) ??
      (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOfBase64Url(VAPID_PUBLIC_KEY) }))
    const response = await fetch(REMINDER_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: pushSubscription.endpoint, playerId: playerId() }),
    })
    if (!response.ok) {
      await pushSubscription.unsubscribe()
      return 'failed'
    }
    await writeReminderMessage()
    track('reminder-on')
    return 'on'
  } catch {
    return 'failed'
  }
}

export async function turnReminderOff() {
  const pushSubscription = await subscription()
  if (!pushSubscription) return
  await fetch(REMINDER_ENDPOINT, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: pushSubscription.endpoint }),
  }).catch(() => {})
  await pushSubscription.unsubscribe()
  track('reminder-off')
}
