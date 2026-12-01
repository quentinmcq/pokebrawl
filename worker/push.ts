import { SITE_URL } from '../src/site'
import { VAPID_PUBLIC_KEY } from '../src/reminder'

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
const base64UrlOfText = (text: string) => base64Url(new TextEncoder().encode(text))

const TOKEN_HOURS = 12

/**
 * The VAPID token a push service asks for (RFC 8292): who sends, signed with the private key, for that service only.
 * One token serves every subscription of the same service.
 */
export async function vapidToken(privateKey: CryptoKey, endpoint: string, now = Date.now()) {
  const header = base64UrlOfText(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  const claims = base64UrlOfText(
    JSON.stringify({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now / 1000) + TOKEN_HOURS * 3600,
      sub: SITE_URL,
    }),
  )
  const unsigned = `${header}.${claims}`
  // Web Crypto signs ECDSA as r‖s, the very form JWT expects.
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(unsigned),
  )
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`
}

export const importVapidKey = (jwk: string) =>
  crypto.subtle.importKey('jwk', JSON.parse(jwk) as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])

// A reminder that could not be delivered within a few hours is no longer worth showing: it would wake people at night.
const TIME_TO_LIVE_SECONDS = 4 * 3600

/**
 * Sends an empty push: the service worker words the notification itself, in the player's language, so the Worker
 * never has to encrypt a payload, which the free plan's 10 ms of computing could not afford for every player.
 * Answers whether the subscription is still alive (a push service forgets an unsubscribed browser: 404 or 410).
 */
export async function sendPush(endpoint: string, token: string) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: `vapid t=${token}, k=${VAPID_PUBLIC_KEY}`,
      ttl: String(TIME_TO_LIVE_SECONDS),
      urgency: 'normal',
      'content-length': '0',
    },
  })
  return { delivered: response.ok, gone: response.status === 404 || response.status === 410, status: response.status }
}
