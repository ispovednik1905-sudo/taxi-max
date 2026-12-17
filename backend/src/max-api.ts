import { config } from './config.js'
import type { ChatInfo } from './chats.js'

type MaxResponse = {
  success?: boolean
  code?: string | null
  message?: unknown
  [key: string]: unknown
}

export class MaxApiError extends Error {
  readonly status: number
  readonly code: string | null

  constructor(status: number, code: string | null, message: string) {
    super(message)
    this.name = 'MaxApiError'
    this.status = status
    this.code = code
  }
}

const MAX_ATTEMPTS = 3

function isRetryable(status: number): boolean {
  return status === 429 || status >= 500
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function maxRequest<T extends MaxResponse>(path: string, options: RequestInit = {}): Promise<T> {
  let lastError: unknown

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(`https://platform-api2.max.ru${path}`, {
        ...options,
        headers: {
          Authorization: config.maxBotToken,
          'Content-Type': 'application/json',
          ...options.headers,
        },
      })

      const payload = (await response.json().catch(() => ({}))) as T
      if (!response.ok || payload.success === false) {
        throw new MaxApiError(
          response.status,
          typeof payload.code === 'string' ? payload.code : null,
          `MAX API error ${response.status}: ${payload.code ?? 'unknown'} ${JSON.stringify(payload.message ?? '')}`,
        )
      }
      return payload
    } catch (error) {
      lastError = error
      const retryable = !(error instanceof MaxApiError) || isRetryable(error.status)
      if (!retryable || attempt === MAX_ATTEMPTS) break
      await sleep(300 * 2 ** (attempt - 1))
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

export async function getChat(chatId: number): Promise<ChatInfo> {
  const payload = await maxRequest<MaxResponse & ChatInfo>(`/chats/${chatId}`)
  const chat = (payload.chat ?? payload) as Record<string, unknown>
  return {
    chatId,
    type: typeof chat.type === 'string' ? chat.type : undefined,
    title: typeof chat.title === 'string' ? chat.title : null,
    link: typeof chat.link === 'string' ? chat.link : null,
    permissions: Array.isArray(chat.permissions) ? (chat.permissions as string[]) : null,
    isAdmin: chat.is_admin === true,
  }
}

type MessageBody = {
  text: string
  format?: 'markdown' | 'html'
  buttons?: Array<Array<Record<string, unknown>>>
}

export async function sendMessage(chatId: number, message: MessageBody): Promise<string | null> {
  const attachments = message.buttons?.length
    ? [{ type: 'inline_keyboard', payload: { buttons: message.buttons } }]
    : undefined

  const body: Record<string, unknown> = { text: message.text }
  if (message.format) body.format = message.format
  if (attachments) body.attachments = attachments

  const payload = await maxRequest<MaxResponse>(`/messages?chat_id=${encodeURIComponent(chatId)}`, {
    method: 'POST',
    body: JSON.stringify(body),
  })

  const sent = payload.message as { mid?: unknown; body?: { mid?: unknown } } | undefined
  const mid = sent?.body?.mid ?? sent?.mid
  return typeof mid === 'string' ? mid : null
}

export async function pinMessage(chatId: number, messageId: string): Promise<void> {
  await maxRequest<MaxResponse>(`/chats/${encodeURIComponent(chatId)}/pin`, {
    method: 'PUT',
    body: JSON.stringify({ message_id: messageId }),
  })
}

export async function sendContactMessage(chatId: number, name: string, phone: string): Promise<string | null> {
  const safeName = name.replace(/[\r\n]/g, ' ').trim() || 'Клиент'
  const safePhone = phone.replace(/[\r\n]/g, '').trim()
  const vcf = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${safeName}`,
    `TEL;TYPE=CELL:${safePhone}`,
    'END:VCARD',
  ].join('\r\n')

  const payload = await maxRequest<MaxResponse>(`/messages?chat_id=${encodeURIComponent(chatId)}`, {
    method: 'POST',
    body: JSON.stringify({
      text: `Контакт клиента: ${safeName}`,
      attachments: [{ type: 'contact', payload: { name: safeName, vcf_phone: safePhone, vcf_info: vcf } }],
    }),
  })

  const sent = payload.message as { mid?: unknown; body?: { mid?: unknown } } | undefined
  const mid = sent?.body?.mid ?? sent?.mid
  return typeof mid === 'string' ? mid : null
}

export async function sendOrderMessage(chatId: number, text: string): Promise<string | null> {
  return sendMessage(chatId, {
    text,
    format: 'html',
    buttons: [
      [
        {
          type: 'open_app',
          text: 'Создать заявку',
          web_app: config.maxBotPublicName,
        },
      ],
    ],
  })
}