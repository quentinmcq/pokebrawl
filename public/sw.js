// Serves the app from a cache so that it opens offline once installed, and refreshes that cache in the background.
// A new name empties the older caches on activation: v1 could keep a « qui gagne ? » page as the app's home, v2 a
// friend's challenge, v3 the sprite sheet under its former address.
const CACHE_NAME = 'pokebrawl-v4'
const APP_SHELL = ['/', '/en/', '/manifest.webmanifest', '/manifest-en.webmanifest', '/sprites.json']
// Where the app leaves the words of the daily reminder (src/reminder.ts): kept across versions.
const REMINDER_CACHE = 'pokebrawl-reminder'
const REMINDER_MESSAGE_PATH = '/reminder-message.json'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(APP_SHELL)
      // The sheet's name follows its content: sprites.json tells which one to keep.
      const sheet = await (await cache.match('/sprites.json')).json()
      await cache.add(`/${sheet.meta.image}`)
    }),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.filter((name) => name !== CACHE_NAME && name !== REMINDER_CACHE).map((name) => caches.delete(name)),
        ),
      ),
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  // The ranking and the counters must always reach the server, never come from a cache.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  // Every link into the app (?a=…, ?defi=…) opens the same page, cached under its path (« / » or « /en/ »); the
  // « qui gagne ? » pages are pages of their own, each under its address.
  const navigation = request.mode === 'navigate'
  const cacheKey = navigation ? url.pathname : request
  // The server writes a friend's challenge into the page it sends for « ?defi=… »: only a plain address is kept.
  // A redirected answer is never kept: when the site moves to its own domain, the old address redirects every page.
  const keeps = (response) => response.ok && !response.redirected && (!navigation || url.search === '')
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(cacheKey)
      const fresh = fetch(request)
        .then((response) => {
          if (response.redirected && new URL(response.url).origin !== self.location.origin) {
            // The site has moved: this old copy is dropped, and the next visit follows the move.
            void caches.delete(CACHE_NAME)
            return navigation ? Response.redirect(response.url, 301) : response
          }
          if (keeps(response)) cache.put(cacheKey, response.clone())
          return response
        })
        .catch(() => cached)
      return cached ?? fresh
    }),
  )
})

const DEFAULT_REMINDER = {
  title: 'Défi du jour · PokéBrawl',
  body: 'Un nouvel adversaire t’attend, le même pour tous. Gagne avec le moins de points possible\u00a0!',
  streakBody: null,
  wonDay: null,
  url: '/',
}

// The days as the app writes them: 2026-12-01, in French time, where a new challenge starts at midnight.
const parisDay = (moment) =>
  new Intl.DateTimeFormat('fr-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(moment)

async function reminderMessage() {
  const cached = await caches.match(REMINDER_MESSAGE_PATH, { cacheName: REMINDER_CACHE }).catch(() => undefined)
  return cached ? { ...DEFAULT_REMINDER, ...(await cached.json()) } : DEFAULT_REMINDER
}

// The Worker sends an empty push to the players who asked for the daily reminder and have not won today yet: the
// words are the app's, in the player's language, and mention the streak while it is still alive.
self.addEventListener('push', (event) => {
  event.waitUntil(
    reminderMessage().then((message) => {
      const yesterday = parisDay(new Date(Date.now() - 24 * 3600 * 1000))
      const streakAlive = message.streakBody && message.wonDay === yesterday
      return self.registration.showNotification(message.title, {
        body: streakAlive ? message.streakBody : message.body,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: 'daily-reminder',
        data: { url: message.url },
      })
    }),
  )
})

// Counted like the app's events, on the real site only: how many players the reminder brought back.
const countReminderOpened = () =>
  self.location.host === 'pokebrawl.fr'
    ? fetch('/api/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'reminder-open' }),
      }).catch(() => {})
    : Promise.resolve()

// An open window is only brought forward, never reloaded: it may be in the middle of a battle.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url ?? DEFAULT_REMINDER.url, self.location.origin).href
  event.waitUntil(
    Promise.all([
      countReminderOpened(),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
        const open = windows.find((client) => new URL(client.url).origin === self.location.origin)
        return open ? open.focus() : self.clients.openWindow(url)
      }),
    ]),
  )
})
