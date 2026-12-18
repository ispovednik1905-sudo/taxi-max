import 'dotenv/config'

function required(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required('DATABASE_URL'),
  maxBotToken: required('MAX_BOT_TOKEN'),
  maxWebhookSecret: required('MAX_WEBHOOK_SECRET'),
  maxBotPublicName: required('MAX_BOT_PUBLIC_NAME'),
  miniAppUrl: process.env.MINI_APP_URL?.trim() || '',
}
