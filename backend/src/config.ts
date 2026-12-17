import 'dotenv/config'

function required(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

function optionalNumberList(name: string): number[] {
  return (process.env[name] ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map(Number)
    .filter((value) => Number.isFinite(value) && value !== 0)
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required('DATABASE_URL'),
  maxBotToken: required('MAX_BOT_TOKEN'),
  maxWebhookSecret: required('MAX_WEBHOOK_SECRET'),
  maxBotPublicName: required('MAX_BOT_PUBLIC_NAME'),
  miniAppUrl: process.env.MINI_APP_URL?.trim() || '',
  targetChatIds: optionalNumberList('TARGET_CHAT_IDS'),
}
