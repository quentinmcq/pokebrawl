import { isPlayerId } from './leaderboard'

/**
 * The daily reminder: a notification, late in the afternoon, to the players who asked for it and have not won today's
 * challenge yet. Nearly every player came once and never again: nothing reached them once the tab was closed.
 */

/** The public half of the key the Worker signs its pushes with (VAPID); the private half is a Worker secret. */
export const VAPID_PUBLIC_KEY =
  'BMEwPgJXBel5LlICetSE5O0cZpw_o5AZUTZ1a28jJmuWQAqs3fDdOpS49p39oUjK5KlfEP-BaYwaZ821AY7sFOY'

// The Worker only ever calls these push services, never an address a visitor made up.
const PUSH_SERVICE_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
]

export const isPushEndpoint = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 1000) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && PUSH_SERVICE_HOSTS.some((host) => host.test(url.hostname))
  } catch {
    return false
  }
}

export interface ReminderSubscription {
  endpoint: string
  /** Who the reminder is for: a player who won today is left alone. */
  playerId: string
}

export function readReminderSubscription(body: unknown): ReminderSubscription | null {
  if (typeof body !== 'object' || body === null) return null
  const { endpoint, playerId } = body as Record<string, unknown>
  if (!isPushEndpoint(endpoint) || !isPlayerId(playerId)) return null
  return { endpoint, playerId }
}

/** What the notification says; the app writes it where the service worker reads it, in the player's language. */
export interface ReminderMessage {
  title: string
  body: string
  /** Said instead of `body` while the streak is alive: won yesterday, today still to play. */
  streakBody: string | null
  wonDay: string | null
  url: string
}

/** Where the app leaves the message for the service worker: a cache both can open. */
export const REMINDER_CACHE = 'pokebrawl-reminder'
export const REMINDER_MESSAGE_PATH = '/reminder-message.json'
