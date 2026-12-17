export type Db = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>
}

export type ChatType = 'DIALOG' | 'CHAT' | 'CHANNEL'

export type TargetChat = {
  chatId: number
  type: ChatType
  canWrite: boolean
  active: boolean
}

export type ChatInfo = {
  chatId?: number
  type?: string
  title?: string | null
  link?: string | null
  permissions?: string[] | null
  isAdmin?: boolean
}

export type ChatApi = {
  getChat: (chatId: number) => Promise<ChatInfo>
}

export type BotUpdate = {
  update_type?: string
  chat_id?: number
  is_channel?: boolean
}

export type ChatStore = {
  upsert: (chat: TargetChat & { title: string | null }) => Promise<void>
  remove: (chatId: number) => Promise<void>
}

const VALID_TYPES: ChatType[] = ['DIALOG', 'CHAT', 'CHANNEL']

function toChatType(value: string | undefined, isChannel: boolean): ChatType {
  if (value && (VALID_TYPES as string[]).includes(value)) return value as ChatType
  return isChannel ? 'CHANNEL' : 'CHAT'
}

function hasWritePermission(info: ChatInfo | null): boolean {
  if (!info) return true
  if (info.isAdmin) return true
  if (!Array.isArray(info.permissions)) return true
  return info.permissions.includes('write')
}

export function createChatStore(db: Db): ChatStore {
  return {
    async upsert(chat) {
      await db.query(
        `INSERT INTO chats (chat_id, type, title, can_write, active, added_at, removed_at)
         VALUES ($1, $2, $3, $4, TRUE, NOW(), NULL)
         ON CONFLICT (chat_id) DO UPDATE SET
           type = EXCLUDED.type,
           title = EXCLUDED.title,
           can_write = EXCLUDED.can_write,
           active = TRUE,
           removed_at = NULL`,
        [chat.chatId, chat.type, chat.title, chat.canWrite],
      )
    },
    async remove(chatId) {
      await db.query(
        `UPDATE chats SET active = FALSE, can_write = FALSE, removed_at = NOW(),
           onboarded_at = NULL, welcome_mid = NULL, invite_mid = NULL, pinned_mid = NULL
         WHERE chat_id = $1`,
        [chatId],
      )
    },
  }
}

export async function listTargetChats(db: Db, targetChatIds: number[] = []): Promise<TargetChat[]> {
  const useFilter = targetChatIds.length > 0
  const { rows } = await db.query(
    `SELECT chat_id, type, can_write, active FROM chats
     WHERE active = TRUE AND can_write = TRUE AND type <> 'DIALOG'
     ${useFilter ? 'AND chat_id = ANY($1::bigint[])' : ''}`,
    useFilter ? [targetChatIds] : [],
  )

  return rows.map((row) => ({
    chatId: Number(row.chat_id),
    type: row.type as ChatType,
    canWrite: Boolean(row.can_write),
    active: Boolean(row.active),
  }))
}

export type AppliedUpdate = 'bot_added' | 'bot_removed' | 'ignored'

export type ApplyResult = {
  status: AppliedUpdate
  info?: ChatInfo | null
}

export async function applyBotUpdate(
  store: ChatStore,
  api: ChatApi,
  update: BotUpdate,
): Promise<ApplyResult> {
  const chatId = Number(update.chat_id)
  if (!Number.isFinite(chatId) || chatId === 0) return { status: 'ignored' }

  if (update.update_type === 'bot_added') {
    let info: ChatInfo | null = null
    try {
      info = await api.getChat(chatId)
    } catch {
      info = null
    }

    await store.upsert({
      chatId,
      type: toChatType(info?.type, Boolean(update.is_channel)),
      title: info?.title ?? null,
      canWrite: hasWritePermission(info),
      active: true,
    })
    return { status: 'bot_added', info }
  }

  if (update.update_type === 'bot_removed') {
    await store.remove(chatId)
    return { status: 'bot_removed' }
  }

  return { status: 'ignored' }
}

export async function upsertBotDialog(store: ChatStore, chatId: number): Promise<void> {
  if (!Number.isFinite(chatId) || chatId === 0) return
  await store.upsert({ chatId, type: 'DIALOG', title: null, canWrite: true, active: true })
}

export async function refreshChatPermissions(db: Db, api: ChatApi): Promise<void> {
  const { rows } = await db.query(
    `SELECT chat_id FROM chats
     WHERE active = TRUE AND can_write = FALSE AND type <> 'DIALOG'
     ORDER BY added_at DESC LIMIT 50`,
  )

  for (const row of rows) {
    const chatId = Number(row.chat_id)
    if (!Number.isFinite(chatId)) continue
    try {
      const info = await api.getChat(chatId)
      if (!hasWritePermission(info)) continue
      await db.query(
        `UPDATE chats SET can_write = TRUE,
           title = COALESCE($2, title),
           type = COALESCE($3, type),
           link = COALESCE($4, link)
         WHERE chat_id = $1`,
        [chatId, info.title ?? null, info.type ?? null, info.link ?? null],
      )
    } catch {
      continue
    }
  }
}