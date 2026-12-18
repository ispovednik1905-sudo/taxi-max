import type { Db } from './chats.js'

export type OrderType = 'taxi' | 'buy_deliver' | 'delivery' | 'sober_driver'

export type OrderPayload = {
  id: number
  type: OrderType
  fromAddress?: string
  fromDistrict?: string
  toAddress?: string
  toDistrict?: string
  whatToBuy?: string
  whatToDeliver?: string
  phone: string
  username: string
  userId: number
  firstName?: string
  lastName?: string
}

const serviceLabels: Record<OrderType, string> = {
  taxi: 'Заказ такси',
  buy_deliver: 'Купить и привести',
  delivery: 'Доставка',
  sober_driver: 'Трезвый водитель',
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function mentionName(order: Pick<OrderPayload, 'firstName' | 'lastName' | 'username'>): string {
  const full = `${order.firstName ?? ''} ${order.lastName ?? ''}`.trim()
  if (full) return full
  return order.username ? `@${order.username}` : 'Пользователь'
}

export function userMentionHtml(order: Pick<OrderPayload, 'userId' | 'firstName' | 'lastName' | 'username'>): string {
  const url = `max://user/${order.userId}`
  return `<a href="${escapeHtml(url)}">${escapeHtml(mentionName(order))}</a>`
}

export function buildOrderText(order: OrderPayload): string {
  let text = `<b>${escapeHtml(serviceLabels[order.type])}</b>\n\n`
  if (order.fromAddress) {
    text += `Откуда: ${escapeHtml(order.fromAddress)}${order.fromDistrict ? ` (${escapeHtml(order.fromDistrict)})` : ''}\n`
  }
  if (order.toAddress) {
    text += `Куда: ${escapeHtml(order.toAddress)}${order.toDistrict ? ` (${escapeHtml(order.toDistrict)})` : ''}\n`
  }
  if (order.whatToBuy) text += `Что купить: ${escapeHtml(order.whatToBuy)}\n`
  if (order.whatToDeliver) text += `Что доставляется: ${escapeHtml(order.whatToDeliver)}\n`
  text += `Телефон: ${escapeHtml(order.phone)}\n`
  text += `Клиент: ${userMentionHtml(order)}`
  if (order.username) text += ` @${escapeHtml(order.username)}`
  text += `\nЗаявка №${order.id}`
  return text
}

export function parseStartParamChatId(startParam: string | null | undefined): number | null {
  const raw = (startParam ?? '').trim()
  if (!/^-?\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id !== 0 ? id : null
}

export function selectSourceChat(options: {
  sourceChatId: number | null
  sourceChatType?: string | null
}): number[] {
  const id = Number(options.sourceChatId)
  if (!Number.isFinite(id) || id === 0) return []
  if ((options.sourceChatType ?? '').trim().toUpperCase() === 'DIALOG') return []
  return [id]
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