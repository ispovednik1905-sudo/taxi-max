import type { Db, TargetChat } from './chats.js'

export type OrderType = 'taxi' | 'buy_deliver' | 'delivery' | 'sober_driver'

export type OrderPayload = {
  id: number
  type: OrderType
  fromAddress?: string
  fromDistrict?: string
  toAddress?: string
  toDistrict?: string
  whatToBuy?: string
  phone: string
  username: string
}

const serviceLabels: Record<OrderType, string> = {
  taxi: 'Заказ такси',
  buy_deliver: 'Купить и привести',
  delivery: 'Доставка',
  sober_driver: 'Трезвый водитель',
}

export function buildOrderText(order: OrderPayload): string {
  let text = `${serviceLabels[order.type]}\n\n`
  if (order.fromAddress) {
    text += `Откуда: ${order.fromAddress}${order.fromDistrict ? ` (${order.fromDistrict})` : ''}\n`
  }
  if (order.toAddress) {
    text += `Куда: ${order.toAddress}${order.toDistrict ? ` (${order.toDistrict})` : ''}\n`
  }
  if (order.whatToBuy) text += `Что купить: ${order.whatToBuy}\n`
  text += `Телефон: ${order.phone}\n`
  if (order.username) text += `Username: @${order.username}\n`
  text += `Заявка №${order.id}`
  return text
}

export function selectTargetChats(
  chats: TargetChat[],
  options: { targetChatIds?: number[]; sourceChatId?: number | null } = {},
): number[] {
  const allowed = new Set((options.targetChatIds ?? []).map(Number))

  const ids = chats
    .filter((chat) => chat.active && chat.canWrite && chat.type !== 'DIALOG')
    .filter((chat) => allowed.size === 0 || allowed.has(chat.chatId))
    .map((chat) => chat.chatId)

  const unique = [...new Set(ids)]
  if (unique.length > 0) return unique

  const fallback = Number(options.sourceChatId)
  return Number.isFinite(fallback) && fallback !== 0 ? [fallback] : []
}

export type PublicationStore = {
  claim: (orderId: number, chatId: number) => Promise<boolean>
  complete: (orderId: number, chatId: number, mid: string | null) => Promise<void>
  fail: (orderId: number, chatId: number, error: string) => Promise<void>
}

export function createPublicationStore(db: Db): PublicationStore {
  return {
    async claim(orderId, chatId) {
      const { rows } = await db.query(
        `INSERT INTO order_publications (order_id, chat_id, status, attempted_at)
         VALUES ($1, $2, 'pending', NOW())
         ON CONFLICT (order_id, chat_id) DO UPDATE SET
           status = 'pending',
           attempts = order_publications.attempts + 1,
           attempted_at = NOW()
         WHERE order_publications.status <> 'published'
         RETURNING chat_id`,
        [orderId, chatId],
      )
      return rows.length > 0
    },
    async complete(orderId, chatId, mid) {
      await db.query(
        `UPDATE order_publications
         SET status = 'published', message_mid = $3, error = NULL, attempted_at = NOW()
         WHERE order_id = $1 AND chat_id = $2`,
        [orderId, chatId, mid],
      )
    },
    async fail(orderId, chatId, error) {
      await db.query(
        `UPDATE order_publications
         SET status = 'failed', error = $3, attempted_at = NOW()
         WHERE order_id = $1 AND chat_id = $2`,
        [orderId, chatId, error.slice(0, 500)],
      )
    },
  }
}

export type PublicationResult = {
  chatId: number
  status: 'published' | 'failed' | 'skipped'
  error?: string
}

export type SendOrder = (chatId: number, text: string) => Promise<string | null>

export async function publishOrder(options: {
  store: PublicationStore
  send: SendOrder
  orderId: number
  chatIds: number[]
  text: string
}): Promise<PublicationResult[]> {
  const { store, send, orderId, chatIds, text } = options
  const results: PublicationResult[] = []

  for (const chatId of [...new Set(chatIds)]) {
    const claimed = await store.claim(orderId, chatId)
    if (!claimed) {
      results.push({ chatId, status: 'skipped' })
      continue
    }

    try {
      const mid = await send(chatId, text)
      await store.complete(orderId, chatId, mid)
      results.push({ chatId, status: 'published' })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await store.fail(orderId, chatId, message)
      results.push({ chatId, status: 'failed', error: message })
    }
  }

  return results
}