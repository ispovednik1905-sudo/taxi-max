import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildInviteText,
  createOnboardingStore,
  onboardChat,
  type OnboardingApi,
  type OnboardingStore,
} from '../src/onboarding.js'

function memoryStore(): OnboardingStore & {
  claimed: Set<number>
  welcome: Map<number, { mid: string | null; pinned: boolean }>
  invite: Map<number, string | null>
} {
  const claimed = new Set<number>()
  const welcome = new Map<number, { mid: string | null; pinned: boolean }>()
  const invite = new Map<number, string | null>()
  return {
    claimed,
    welcome,
    invite,
    async claim(chatId) {
      if (claimed.has(chatId)) return false
      claimed.add(chatId)
      return true
    },
    async release(chatId) {
      claimed.delete(chatId)
    },
    async saveWelcome(chatId, mid, pinned) {
      welcome.set(chatId, { mid, pinned })
    },
    async saveInvite(chatId, mid) {
      invite.set(chatId, mid)
    },
  }
}

function apiWith(overrides: Partial<OnboardingApi> = {}): OnboardingApi & { sent: Array<{ chatId: number; text: string }>; pins: Array<{ chatId: number; mid: string }> } {
  const sent: Array<{ chatId: number; text: string }> = []
  const pins: Array<{ chatId: number; mid: string }> = []
  return {
    sent,
    pins,
    async sendMessage(chatId, message) {
      sent.push({ chatId, text: message.text })
      return `mid-${sent.length}`
    },
    async pinMessage(chatId, mid) {
      pins.push({ chatId, mid })
    },
    ...overrides,
  }
}

test('buildInviteText requires a link', () => {
  assert.equal(buildInviteText(null), null)
  assert.equal(buildInviteText('  '), null)
  assert.match(buildInviteText('https://max.ru/join/abc') ?? '', /Приглашайте в чат: https:\/\/max\.ru\/join\/abc/)
})

test('onboardChat sends welcome, pins it and sends invite', async () => {
  const store = memoryStore()
  const api = apiWith()

  const result = await onboardChat(store, api, 10, { link: 'https://max.ru/join/abc' }, 'https://max.ru/taxi_bot?startapp=10')

  assert.equal(result, 'onboarded')
  assert.equal(api.sent.length, 2)
  assert.match(api.sent[0].text, /Как пользоваться приложением/)
  assert.match(api.sent[1].text, /Приглашайте в чат/)
  assert.deepEqual(api.pins, [{ chatId: 10, mid: 'mid-1' }])
  assert.deepEqual(store.welcome.get(10), { mid: 'mid-1', pinned: true })
  assert.equal(store.invite.get(10), 'mid-2')
})

test('onboardChat without link skips invite', async () => {
  const store = memoryStore()
  const api = apiWith()

  await onboardChat(store, api, 11, {}, 'taxi_bot')

  assert.equal(api.sent.length, 1)
  assert.equal(store.invite.has(11), false)
})

test('onboardChat is idempotent for the same chat', async () => {
  const store = memoryStore()
  const api = apiWith()

  await onboardChat(store, api, 12, {}, 'taxi_bot')
  const second = await onboardChat(store, api, 12, {}, 'taxi_bot')

  assert.equal(second, 'skipped')
  assert.equal(api.sent.length, 1)
})

test('onboardChat keeps welcome when pinning is not allowed', async () => {
  const store = memoryStore()
  const api = apiWith({
    async pinMessage() {
      throw new Error('access.denied')
    },
  })

  const result = await onboardChat(store, api, 13, {}, 'taxi_bot')

  assert.equal(result, 'onboarded')
  assert.deepEqual(store.welcome.get(13), { mid: 'mid-1', pinned: false })
})

test('onboardChat releases the claim when sending fails', async () => {
  const store = memoryStore()
  const api = apiWith({
    async sendMessage() {
      throw new Error('chat.denied')
    },
  })

  const result = await onboardChat(store, api, 14, {}, 'taxi_bot')

  assert.equal(result, 'failed')
  assert.equal(store.claimed.has(14), false)
})

test('createOnboardingStore claims chats using SQL update', async () => {
  const queries: Array<{ text: string; params?: unknown[] }> = []
  const store = createOnboardingStore({
    async query(text, params) {
      queries.push({ text, params })
      return { rows: [{ chat_id: 1 }] }
    },
  })

  assert.equal(await store.claim(1), true)
  assert.match(queries[0].text, /onboarded_at IS NULL/)
})