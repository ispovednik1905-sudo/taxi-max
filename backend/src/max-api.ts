import { config } from './config.js'

type MaxResponse = {
  success?: boolean
  message?: unknown
  code?: string | null
}

async function maxRequest(path: string, options: RequestInit = {}): Promise<MaxResponse> {
  const response = await fetch(`https://platform-api2.max.ru${path}`, {
    ...options,
    headers: {
      Authorization: config.maxBotToken,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })

  const payload = (await response.json().catch(() => ({}))) as MaxResponse
  if (!response.ok || payload.success === false) {
    throw new Error(`MAX API error ${response.status}: ${payload.code ?? 'unknown'} ${JSON.stringify(payload.message ?? '')}`)
  }
  return payload
}

export async function publishOrder(order: {
  id: number
  type: 'taxi' | 'buy_deliver' | 'delivery' | 'sober_driver'
  fromAddress?: string
  fromDistrict?: string
  toAddress?: string
  toDistrict?: string
  whatToBuy?: string
  phone: string
  username: string
  sourceChatId: number
}) {
  const labels = {
    taxi: 'Заказ такси',
    buy_deliver: 'Купить и привести',
    delivery: 'Доставка',
    sober_driver: 'Трезвый водитель',
  }

  let text = `**${labels[order.type]}**\n\n`
  if (order.fromAddress) text += `Откуда: ${order.fromAddress}${order.fromDistrict ? ` (${order.fromDistrict})` : ''}\n`
  if (order.toAddress) text += `Куда: ${order.toAddress}${order.toDistrict ? ` (${order.toDistrict})` : ''}\n`
  if (order.whatToBuy) text += `Что купить: ${order.whatToBuy}\n`
  text += `Телефон: ${order.phone}\n`
  if (order.username) text += `Username: @${order.username}\n`
  text += `Заявка №${order.id}`

  return maxRequest(`/messages?chat_id=${encodeURIComponent(order.sourceChatId)}`, {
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
}
