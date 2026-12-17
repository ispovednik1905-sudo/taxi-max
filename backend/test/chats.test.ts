import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyBotUpdate,
  upsertBotDialog,
  type ChatApi,
  type ChatInfo,
  type ChatStore,
  type TargetChat,
} from '../src/chats.js'

function memoryStore(): ChatStore & { chats: Map<number, TargetChat & { title: string | null }> } {
  const chats = new Map<number, TargetChat & { title: string | null }>()
  return {
    chats,
    async upsert(chat) {
      chats.set(chat.chatId, chat)
    },
    async remove(chatId) {
      const current = chats.get(chatId)
      if (current) chats.set(chatId, { ...current, active: false, canWrite: false })
    },
  }
}

const apiWith = (info: ChatInfo | null): ChatApi => ({
  async getChat() {
    if (!info) throw new Error('not found')
    return info
  },
})

test('bot_added stores a group with write permission', async () => {
  const store = memoryStore()
  const applied = await applyBotUpdate(store, apiWith({
    type: 'CHAT',
    title: 'Такси Москва',
    permissions: ['read_all_messages', 'write'],
  }), { update_type: 'bot_added', chat_id: 10, is_channel: false })

  assert.equal(applied.status, 'bot_added')
  assert.deepEqual(store.chats.get(10), {
    chatId: 10,
    type: 'CHAT',
    title: 'Такси Москва',
    canWrite: true,
    active: true,
  })
})

test('bot_added without permissions info assumes writable and marks channel type', async () => {
  const store = memoryStore()
  await applyBotUpdate(store, apiWith(null), {
    update_type: 'bot_added',
    chat_id: 11,
    is_channel: true,
  })

  assert.equal(store.chats.get(11)?.type, 'CHANNEL')
  assert.equal(store.chats.get(11)?.canWrite, true)
})

test('bot_added respects missing write permission', async () => {
  const store = memoryStore()
  await applyBotUpdate(store, apiWith({ type: 'CHAT', permissions: ['read_all_messages'] }), {
    update_type: 'bot_added',
    chat_id: 12,
  })

  assert.equal(store.chats.get(12)?.canWrite, false)
})

test('bot_removed deactivates the chat', async () => {
  const store = memoryStore()
  await applyBotUpdate(store, apiWith({ type: 'CHAT', permissions: ['write'] }), {
    update_type: 'bot_added',
    chat_id: 10,
  })
  const applied = await applyBotUpdate(store, apiWith(null), {
    update_type: 'bot_removed',
    chat_id: 10,
  })

  assert.equal(applied.status, 'bot_removed')
  assert.equal(store.chats.get(10)?.active, false)
  assert.equal(store.chats.get(10)?.canWrite, false)
})

test('bot_started stores dialog chats, which are never targets', async () => {
  const store = memoryStore()
  await upsertBotDialog(store, 77)

  assert.equal(store.chats.get(77)?.type, 'DIALOG')
})

test('updates without chat_id are ignored', async () => {
  const store = memoryStore()
  const applied = await applyBotUpdate(store, apiWith(null), { update_type: 'bot_added' })
  assert.equal(applied.status, 'ignored')
  assert.equal(store.chats.size, 0)
})