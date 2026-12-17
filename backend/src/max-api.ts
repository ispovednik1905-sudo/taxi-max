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
    permissions: Array.isArray(chat.permissions) ? (chat.permissions as string[]) : null,
    isAdmin: chat.is_admin === true,
  }
}

export async function sendOrderMessage(chatId: number, text: string): Promise<string | null> {
  const payload = await maxRequest<MaxResponse>(`/messages?chat_id=${encodeURIComponent(chatId)}`, {
    method: 'POST',
    body: JSON.stringify({
      text,
      attachments: [
        {
          type: 'inline_keyboard',
          payload: {
            buttons: [
              [
                {
                  type: 'open_app',
                  text: 'Создать заявку',
                  web_app: config.maxBotPublicName,
                },
              ],
            ],
          },
        },
      ],
    }),
  })

  const message = payload.message as { mid?: unknown; body?: { mid?: unknown } } | undefined
  const mid = message?.body?.mid ?? message?.mid
  return typeof mid === 'string' ? mid : null
}