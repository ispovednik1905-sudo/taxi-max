import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { InvalidInitDataError, validateInitData } from '../src/init-data.js'

const token = 'test-bot-token'
const now = 1_700_000_000

function sign(fields: Record<string, string>, botToken = token) {
  const params = new URLSearchParams(fields)
  params.delete('hash')
  const check = [...params.keys()]
    .sort()
    .map((key) => `${key}=${params.get(key) ?? ''}`)
    .join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest()
  return createHmac('sha256', secret).update(check).digest('hex')
}

function makeInitData(fields: Record<string, string>, botToken = token) {
  const params = new URLSearchParams(fields)
  params.set('hash', sign(fields, botToken))
  return params.toString()
}

test('accepts valid MAX initData and extracts chat/user', () => {
  const initData = makeInitData({
    auth_date: String(now - 60),
    user: JSON.stringify({ id: 42, first_name: 'Test', username: 'test_user' }),
    chat: JSON.stringify({ id: 77, type: 'CHAT' }),
  })

  const payload = validateInitData(initData, token, now)
  assert.equal(payload.user.id, 42)
  assert.equal(payload.chatId, 77)
  assert.equal(payload.chatType, 'CHAT')
})

test('extracts dialog chat type from MAX initData', () => {
  const initData = makeInitData({
    auth_date: String(now - 60),
    user: JSON.stringify({ id: 42, first_name: 'Test', username: 'test_user' }),
    chat: JSON.stringify({ id: 77, type: 'DIALOG' }),
  })

  const payload = validateInitData(initData, token, now)
  assert.equal(payload.chatId, 77)
  assert.equal(payload.chatType, 'DIALOG')
})

test('extracts start_param from MAX initData', () => {
  const initData = makeInitData({
    auth_date: String(now - 60),
    user: JSON.stringify({ id: 42, first_name: 'Test', username: 'test_user' }),
    chat: JSON.stringify({ id: 77, type: 'DIALOG' }),
    start_param: '-81147113332058',
  })

  const payload = validateInitData(initData, token, now)
  assert.equal(payload.startParam, '-81147113332058')
})

test('rejects tampered MAX initData', () => {
  const initData = new URLSearchParams(makeInitData({
    auth_date: String(now - 60),
    user: JSON.stringify({ id: 42, first_name: 'Test', username: 'test_user' }),
  }))
  initData.set('auth_date', String(now))

  assert.throws(
    () => validateInitData(initData.toString(), token, now),
    InvalidInitDataError,
  )
})

test('rejects expired MAX initData', () => {
  const initData = makeInitData({
    auth_date: String(now - 3601),
    user: JSON.stringify({ id: 42, first_name: 'Test', username: 'test_user' }),
  })
  assert.throws(
    () => validateInitData(initData, token, now),
    /auth_date is expired/,
  )
})
