import Fastify from 'fastify'
import pg from 'pg'
import { z } from 'zod'
import { config } from './config.js'
import { InvalidInitDataError, validateInitData } from './init-data.js'
import { getChat, miniAppLink, pinMessage, sendMessage, sendOrderMessage } from './max-api.js'
import {
  applyBotUpdate,
  createChatStore,
  upsertBotDialog,
  type BotUpdate,
} from './chats.js'
import { createOnboardingStore, onboardChat } from './onboarding.js'
import {
  buildOrderText,
  createPublicationStore,
  parseStartParamChatId,
  publishOrder,
  selectSourceChat,
  type OrderType,
} from './publication.js'

const { Pool } = pg
const pool = new Pool({ connectionString: config.databaseUrl })
const chatStore = createChatStore(pool)
const publicationStore = createPublicationStore(pool)
const onboardingStore = createOnboardingStore(pool)

const orderSchema = z.object({
  initData: z.string().min(1),
  type: z.enum(['taxi', 'buy_deliver', 'delivery', 'sober_driver']),
  fromAddress: z.string().trim().max(300).optional(),
  fromDistrict: z.string().trim().max(100).optional(),
  toAddress: z.string().trim().max(300).optional(),
  toDistrict: z.string().trim().max(100).optional(),
  whatToBuy: z.string().trim().max(1000).optional(),
  whatToDeliver: z.string().trim().max(1000).optional(),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{5,30}$/, 'invalid phone number'),
})

export const app = Fastify({
  logger: true,
})

app.addHook('onSend', async (_request, reply, payload) => {
  reply.header('X-Content-Type-Options', 'nosniff')
  reply.header('Referrer-Policy', 'no-referrer')
  return payload
})

app.get('/healthz', async () => ({ ok: true }))

app.post('/webhook', async (request, reply) => {
  const secret = request.headers['x-max-bot-api-secret']
  if (typeof secret !== 'string' || secret !== config.maxWebhookSecret) {
    return reply.code(403).send({ error: 'invalid secret' })
  }

  const body = request.body ?? {}
  const updates = (Array.isArray(body) ? body : [body]) as BotUpdate[]

  for (const update of updates) {
    if (update.update_type === 'bot_added' || update.update_type === 'bot_removed') {
      const result = await applyBotUpdate(chatStore, { getChat }, update)
      const chatId = Number(update.chat_id)

      if (result.status === 'bot_added' && Number.isFinite(chatId)) {
        const onboarding = await onboardChat(
          onboardingStore,
          { sendMessage, pinMessage },
          chatId,
          result.info ?? {},
          miniAppLink(chatId),
        )
        request.log.info(
          { updateType: update.update_type, chatId, applied: result.status, onboarding },
          'MAX chat membership update',
        )
        continue
      }

      request.log.info(
        { updateType: update.update_type, chatId: update.chat_id, applied: result.status },
        'MAX chat membership update',
      )
      continue
    }

    if (update.update_type === 'bot_started') {
      await upsertBotDialog(chatStore, Number(update.chat_id))
      request.log.info({ updateType: update.update_type, chatId: update.chat_id }, 'MAX bot started')
      continue
    }

    if (update.update_type === 'message_created') {
      request.log.info({ updateType: update.update_type, chatId: update.chat_id }, 'MAX message update')
    }
  }

  return reply.code(200).send({ ok: true })
})

app.post('/api/orders', async (request, reply) => {
  const parsed = orderSchema.safeParse(request.body)
  if (!parsed.success) {
    return reply.code(400).send({ error: 'invalid order', issues: parsed.error.flatten() })
  }

  let initData
  try {
    initData = validateInitData(parsed.data.initData, config.maxBotToken)
  } catch (error) {
    if (error instanceof InvalidInitDataError) {
      return reply.code(401).send({ error: error.message })
    }
    throw error
  }

  if (!initData.chatId) {
    return reply.code(400).send({ error: 'Mini App must be opened from a chat' })
  }

  let chatType = initData.chatType
  if (!chatType) {
    const chatResult = await pool.query('SELECT type FROM chats WHERE chat_id = $1', [
      initData.chatId,
    ])
    chatType = typeof chatResult.rows[0]?.type === 'string' ? chatResult.rows[0].type : null
  }

  let targetChatIds = selectSourceChat({
    sourceChatId: initData.chatId,
    sourceChatType: chatType,
  })

  if (targetChatIds.length === 0) {
    const startParamChatId = parseStartParamChatId(initData.startParam)
    if (startParamChatId !== null) {
      const knownGroup = await pool.query(
        `SELECT 1 FROM chats
         WHERE chat_id = $1 AND active = TRUE AND can_write = TRUE AND type <> 'DIALOG'`,
        [startParamChatId],
      )
      if (knownGroup.rowCount) targetChatIds = [startParamChatId]
    }
  }

  if (targetChatIds.length === 0) {
    request.log.info(
      { chatId: initData.chatId, chatType },
      'Order rejected: source chat is not a group',
    )
    return reply.code(400).send({
      error: 'order must be created from a group chat',
      code: 'group_required',
      hint: 'Open the Mini App from the group or channel chat and submit again',
    })
  }

  const username = initData.user.username?.replace(/^@/, '') ?? ''
  const client = await pool.connect()
  let orderId: number
  try {
    await client.query('BEGIN')
    const result = await client.query(
      `INSERT INTO orders (
        type, from_address, from_district, to_address, to_district,
        what_to_buy, what_to_deliver, phone, username, user_id, source_chat_id, first_name, last_name
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING id, created_at`,
      [
        parsed.data.type,
        parsed.data.fromAddress ?? null,
        parsed.data.fromDistrict ?? null,
        parsed.data.toAddress ?? null,
        parsed.data.toDistrict ?? null,
        parsed.data.whatToBuy ?? null,
        parsed.data.whatToDeliver ?? null,
        parsed.data.phone,
        username,
        initData.user.id,
        initData.chatId,
        initData.user.first_name ?? '',
        initData.user.last_name ?? '',
      ],
    )
    await client.query('COMMIT')
    orderId = Number(result.rows[0].id)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }

  const order = {
    id: orderId,
    type: parsed.data.type as OrderType,
    fromAddress: parsed.data.fromAddress,
    fromDistrict: parsed.data.fromDistrict,
    toAddress: parsed.data.toAddress,
    toDistrict: parsed.data.toDistrict,
    whatToBuy: parsed.data.whatToBuy,
    whatToDeliver: parsed.data.whatToDeliver,
    phone: parsed.data.phone,
    username,
    userId: initData.user.id,
    firstName: initData.user.first_name ?? '',
    lastName: initData.user.last_name ?? '',
  }

  try {
    const publications = await publishOrder({
      store: publicationStore,
      send: sendOrderMessage,
      orderId: order.id,
      chatIds: targetChatIds,
      text: buildOrderText(order),
    })

    const published = publications.some((item) => item.status === 'published')
    await pool.query(
      `UPDATE orders SET publication_status = $2, published_at = CASE WHEN $2 = 'published' THEN NOW() ELSE NULL END WHERE id = $1`,
      [order.id, published ? 'published' : 'failed'],
    )

    if (!published) {
      request.log.error({ orderId: order.id, publications }, 'Failed to publish MAX order')
    }

    return reply.code(201).send({
      ok: true,
      orderId: order.id,
      published,
      publications,
    })
  } catch (error) {
    await pool.query(`UPDATE orders SET publication_status = 'failed' WHERE id = $1`, [order.id])
    request.log.error({ err: error, orderId: order.id }, 'Failed to publish MAX order')
    return reply.code(201).send({
      ok: true,
      orderId: order.id,
      published: false,
      error: 'saved but publication failed',
    })
  }
})

const close = async () => {
  await app.close()
  await pool.end()
}

process.on('SIGINT', close)
process.on('SIGTERM', close)

await app.listen({ port: config.port, host: '127.0.0.1' })