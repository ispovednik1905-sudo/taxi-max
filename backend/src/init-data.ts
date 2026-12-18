import { createHmac, timingSafeEqual } from 'node:crypto'

export class InvalidInitDataError extends Error {}

export type InitDataPayload = {
  user: {
    id: number
    first_name: string
    last_name?: string
    username: string | null
  }
  chatId: number | null
  chatType: string | null
  authDate: number
  queryId?: string
  startParam: string | null
}

export function validateInitData(
  initData: string,
  botToken: string,
  now = Math.floor(Date.now() / 1000),
): InitDataPayload {
  if (!initData) throw new InvalidInitDataError('init_data is empty')

  const params = new URLSearchParams(initData)
  const hash = params.get('hash')
  if (!hash) throw new InvalidInitDataError('hash is missing')

  params.delete('hash')
  const dataCheckString = [...params.keys()]
    .sort()
    .map((key) => `${key}=${params.get(key) ?? ''}`)
    .join('\n')

  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest()
  const computed = createHmac('sha256', secretKey).update(dataCheckString).digest('hex')
  const computedBuffer = Buffer.from(computed, 'hex')
  const receivedBuffer = Buffer.from(hash, 'hex')

  if (
    computedBuffer.length !== receivedBuffer.length ||
    !timingSafeEqual(computedBuffer, receivedBuffer)
  ) {
    throw new InvalidInitDataError('signature mismatch')
  }

  const authDate = Number(params.get('auth_date'))
  if (!Number.isFinite(authDate) || authDate <= 0) {
    throw new InvalidInitDataError('auth_date is missing or invalid')
  }
  if (now - authDate > 60 * 60) throw new InvalidInitDataError('auth_date is expired')
  if (authDate - now > 5 * 60) throw new InvalidInitDataError('auth_date is in the future')

  const userRaw = params.get('user')
  if (!userRaw) throw new InvalidInitDataError('user is missing')

  let user: InitDataPayload['user']
  try {
    user = JSON.parse(userRaw)
  } catch {
    throw new InvalidInitDataError('user is not valid JSON')
  }
  if (!user || typeof user.id !== 'number') {
    throw new InvalidInitDataError('user.id is missing')
  }

  let chatId: number | null = null
  let chatType: string | null = null
  const chatRaw = params.get('chat')
  if (chatRaw) {
    try {
      const chat = JSON.parse(chatRaw) as { id?: unknown; type?: unknown }
      chatId = typeof chat.id === 'number' ? chat.id : null
      chatType = typeof chat.type === 'string' ? chat.type : null
    } catch {
      chatId = null
      chatType = null
    }
  }

  return {
    user,
    chatId,
    chatType,
    authDate,
    queryId: params.get('query_id') ?? undefined,
    startParam: params.get('start_param'),
  }
}
