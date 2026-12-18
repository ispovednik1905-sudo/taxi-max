import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildOrderText,
  escapeHtml,
  mentionName,
  parseStartParamChatId,
  publishOrder,
  selectSourceChat,
  userMentionHtml,
  type PublicationStore,
  type SendOrder,
} from '../src/publication.js'

const baseOrder = {
  id: 7,
  type: 'taxi' as const,
  fromAddress: 'Ленина 1',
  fromDistrict: 'Центр',
  toAddress: 'Мира 2',
  toDistrict: 'Север',
  phone: '+79990000000',
  username: 'kilo_test',
  userId: 34821685,
  firstName: 'Денис',
  lastName: 'Зам Рук Про БелАЗ',
}

test('escapeHtml neutralizes markup characters', () => {
  assert.equal(escapeHtml('<b>&"</b>'), '&lt;b&gt;&amp;&quot;&lt;/b&gt;')
})

test('mentionName prefers profile name and falls back to username', () => {
  assert.equal(mentionName(baseOrder), 'Денис Зам Рук Про БелАЗ')
  assert.equal(mentionName({ username: 'kilo_test' }), '@kilo_test')
  assert.equal(mentionName({}), 'Пользователь')
})

test('userMentionHtml links to the MAX user profile', () => {
  assert.equal(
    userMentionHtml(baseOrder),
    '<a href="max://user/34821685">Денис Зам Рук Про БелАЗ</a>',
  )
})

test('buildOrderText includes mention, addresses, phone and order number', () => {
  const text = buildOrderText(baseOrder)
  assert.match(text, /<b>Заказ такси<\/b>/)
  assert.match(text, /Откуда: Ленина 1 \(Центр\)/)
  assert.match(text, /Куда: Мира 2 \(Север\)/)
  assert.match(text, /Телефон: \+79990000000/)
  assert.match(text, /Клиент: <a href="max:\/\/user\/34821685">Денис Зам Рук Про БелАЗ<\/a> @kilo_test/)
  assert.match(text, /Заявка №7/)
})

test('buildOrderText includes what is being delivered for delivery orders', () => {
  const text = buildOrderText({
    ...baseOrder,
    type: 'delivery',
    whatToDeliver: 'Документы в конверте',
  })
  assert.match(text, /<b>Доставка<\/b>/)
  assert.match(text, /Что доставляется: Документы в конверте/)
  assert.doesNotMatch(text, /Что купить/)
})

test('buildOrderText escapes user input and omits empty username', () => {
  const text = buildOrderText({
    ...baseOrder,
    fromAddress: '<script>alert(1)</script>',
    username: '',
    firstName: 'Иван',
    lastName: '',
  })
  assert.match(text, /Откуда: &lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.doesNotMatch(text, /@/)
  assert.match(text, /<a href="max:\/\/user\/34821685">Иван<\/a>/)
})

test('selectSourceChat publishes only to the source group or channel', () => {
  assert.deepEqual(selectSourceChat({ sourceChatId: 55, sourceChatType: 'CHAT' }), [55])
  assert.deepEqual(selectSourceChat({ sourceChatId: -100, sourceChatType: 'CHANNEL' }), [-100])
})

test('selectSourceChat skips dialogs and missing chats', () => {
  assert.deepEqual(selectSourceChat({ sourceChatId: 55, sourceChatType: 'DIALOG' }), [])
  assert.deepEqual(selectSourceChat({ sourceChatId: 55, sourceChatType: 'dialog' }), [])
  assert.deepEqual(selectSourceChat({ sourceChatId: null, sourceChatType: 'CHAT' }), [])
  assert.deepEqual(selectSourceChat({ sourceChatId: 0, sourceChatType: 'CHAT' }), [])
})

test('selectSourceChat tries the source chat when type is unknown', () => {
  assert.deepEqual(selectSourceChat({ sourceChatId: 55, sourceChatType: null }), [55])
  assert.deepEqual(selectSourceChat({ sourceChatId: 55 }), [55])
})

test('parseStartParamChatId accepts only non-zero chat ids', () => {
  assert.equal(parseStartParamChatId('-81147113332058'), -81147113332058)
  assert.equal(parseStartParamChatId(' 42 '), 42)
  assert.equal(parseStartParamChatId(''), null)
  assert.equal(parseStartParamChatId(null), null)
  assert.equal(parseStartParamChatId('0'), null)
  assert.equal(parseStartParamChatId('abc'), null)
  assert.equal(parseStartParamChatId('-81147113332058;drop'), null)
})

function memoryStore(): PublicationStore & { rows: Map<string, string> } {
  const rows = new Map<string, string>()
  return {
    rows,
    async claim(orderId, chatId) {
      const key = `${orderId}:${chatId}`
      if (rows.get(key) === 'published') return false
      rows.set(key, 'pending')
      return true
    },
    async complete(orderId, chatId) {
      rows.set(`${orderId}:${chatId}`, 'published')
    },
    async fail(orderId, chatId) {
      rows.set(`${orderId}:${chatId}`, 'failed')
    },
  }
}

test('publishOrder publishes once per chat and skips repeats', async () => {
  const store = memoryStore()
  const sent: number[] = []
  const send: SendOrder = async (chatId) => {
    sent.push(chatId)
    return `mid-${chatId}`
  }

  const first = await publishOrder({ store, send, orderId: 1, chatIds: [10, 11, 10], text: 'x' })
  assert.deepEqual(first.map((item) => item.status), ['published', 'published'])

  const second = await publishOrder({ store, send, orderId: 1, chatIds: [10, 11], text: 'x' })
  assert.deepEqual(second.map((item) => item.status), ['skipped', 'skipped'])
  assert.deepEqual(sent, [10, 11])
})

test('publishOrder keeps going when one chat fails', async () => {
  const store = memoryStore()
  const send: SendOrder = async (chatId) => {
    if (chatId === 10) throw new Error('chat.denied')
    return 'mid'
  }

  const results = await publishOrder({ store, send, orderId: 2, chatIds: [10, 11], text: 'x' })
  assert.equal(results[0].status, 'failed')
  assert.match(results[0].error ?? '', /chat\.denied/)
  assert.equal(results[1].status, 'published')
})

test('publishOrder retries a previously failed chat', async () => {
  const store = memoryStore()
  let attempts = 0
  const send: SendOrder = async () => {
    attempts += 1
    if (attempts === 1) throw new Error('temporary')
    return 'mid'
  }

  const first = await publishOrder({ store, send, orderId: 3, chatIds: [10], text: 'x' })
  assert.equal(first[0].status, 'failed')

  const second = await publishOrder({ store, send, orderId: 3, chatIds: [10], text: 'x' })
  assert.equal(second[0].status, 'published')
})