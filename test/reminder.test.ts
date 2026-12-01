import { describe, expect, test } from 'vitest'
import { isPushEndpoint, readReminderSubscription } from '../src/reminder'
import { vapidToken } from '../worker/push'

const PLAYER_ID = '0b5f1c2e-7d3a-4f6b-9c8d-1e2f3a4b5c6d'
const FIREBASE = 'https://fcm.googleapis.com/fcm/send/abc:def'
const decodeTokenPart = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString())

describe('push endpoints', () => {
  test('accepts the push services of the browsers', () => {
    expect(isPushEndpoint(FIREBASE)).toBe(true)
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/gAAAA')).toBe(true)
    expect(isPushEndpoint('https://web.push.apple.com/QGuQyavXut')).toBe(true)
    expect(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=AwYAAA')).toBe(true)
  })

  test('refuses any other address, so the Worker never calls one a visitor made up', () => {
    expect(isPushEndpoint('https://example.com/push')).toBe(false)
    expect(isPushEndpoint('https://fcm.googleapis.com.example.com/push')).toBe(false)
    expect(isPushEndpoint('http://fcm.googleapis.com/fcm/send/abc')).toBe(false)
    expect(isPushEndpoint(`${FIREBASE}${'a'.repeat(1000)}`)).toBe(false)
    expect(isPushEndpoint('not a url')).toBe(false)
    expect(isPushEndpoint(42)).toBe(false)
  })

  test('reads a subscription only with a valid player id', () => {
    expect(readReminderSubscription({ endpoint: FIREBASE, playerId: PLAYER_ID })).toEqual({
      endpoint: FIREBASE,
      playerId: PLAYER_ID,
    })
    expect(readReminderSubscription({ endpoint: FIREBASE, playerId: 'someone' })).toBeNull()
    expect(readReminderSubscription(null)).toBeNull()
  })
})

describe('VAPID token', () => {
  test('is signed for the push service only, and checks out with the public key', async () => {
    const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
    const now = Date.UTC(2026, 11, 1, 17)
    const token = await vapidToken(keys.privateKey, FIREBASE, now)
    const [header, claims, signature] = token.split('.') as [string, string, string]
    expect(decodeTokenPart(header)).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(decodeTokenPart(claims)).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: now / 1000 + 12 * 3600,
      sub: 'https://pokebrawl.fr',
    })
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      keys.publicKey,
      Buffer.from(signature, 'base64url'),
      new TextEncoder().encode(`${header}.${claims}`),
    )
    expect(valid).toBe(true)
  })
})
