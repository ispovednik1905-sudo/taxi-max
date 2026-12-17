import type { ChatInfo, Db } from './chats.js'

export type OnboardingMessage = {
  text: string
  buttons: Array<Array<Record<string, unknown>>>
}

export type OnboardingApi = {
  sendMessage: (chatId: number, message: OnboardingMessage) => Promise<string | null>
  pinMessage: (chatId: number, mid: string) => Promise<void>
}

export type OnboardingStore = {
  claim: (chatId: number) => Promise<boolean>
  release: (chatId: number) => Promise<void>
  saveWelcome: (chatId: number, mid: string | null, pinned: boolean) => Promise<void>
  saveInvite: (chatId: number, mid: string | null) => Promise<void>
}

export const welcomeText = [
  'Как пользоваться приложением',
  '',
  '1. Нажмите «Открыть приложение».',
  '2. Выберите услугу: такси, купить и привести, доставка или трезвый водитель.',
  '3. Укажите адреса и телефон.',
  '4. Отправьте заявку — она появится в этом чате.',
  '',
  'Заявка создаётся из мини-приложения, открытого в этом чате.',
].join('\n')

export function buildInviteText(link: string | null | undefined): string | null {
  const value = link?.trim()
  if (!value) return null
  return `Приглашайте в чат: ${value}`
}

export function openAppButtons(publicName: string): Array<Array<Record<string, unknown>>> {
  return [[{ type: 'open_app', text: 'Открыть приложение', web_app: publicName }]]
}

export function linkButtons(link: string): Array<Array<Record<string, unknown>>> {
  return [[{ type: 'link', text: 'Пригласить', url: link }]]
}

export function createOnboardingStore(db: Db): OnboardingStore {
  return {
    async claim(chatId) {
      const { rows } = await db.query(
        `UPDATE chats SET onboarded_at = NOW()
         WHERE chat_id = $1 AND onboarded_at IS NULL
         RETURNING chat_id`,
        [chatId],
      )
      return rows.length > 0
    },
    async release(chatId) {
      await db.query('UPDATE chats SET onboarded_at = NULL WHERE chat_id = $1', [chatId])
    },
    async saveWelcome(chatId, mid, pinned) {
      await db.query(
        'UPDATE chats SET welcome_mid = $2, pinned_mid = $3 WHERE chat_id = $1',
        [chatId, mid, pinned ? mid : null],
      )
    },
    async saveInvite(chatId, mid) {
      await db.query('UPDATE chats SET invite_mid = $2 WHERE chat_id = $1', [chatId, mid])
    },
  }
}

export type OnboardingResult = 'onboarded' | 'skipped' | 'failed'

export async function onboardChat(
  store: OnboardingStore,
  api: OnboardingApi,
  chatId: number,
  info: ChatInfo,
  publicName: string,
): Promise<OnboardingResult> {
  if (!(await store.claim(chatId))) return 'skipped'

  let welcomeMid: string | null = null
  try {
    welcomeMid = await api.sendMessage(chatId, {
      text: welcomeText,
      buttons: openAppButtons(publicName),
    })
  } catch {
    await store.release(chatId)
    return 'failed'
  }

  let pinned = false
  if (welcomeMid) {
    try {
      await api.pinMessage(chatId, welcomeMid)
      pinned = true
    } catch {
      pinned = false
    }
  }
  await store.saveWelcome(chatId, welcomeMid, pinned)

  const inviteText = buildInviteText(info.link)
  if (inviteText && info.link) {
    try {
      const inviteMid = await api.sendMessage(chatId, {
        text: inviteText,
        buttons: linkButtons(info.link),
      })
      await store.saveInvite(chatId, inviteMid)
    } catch {
      await store.saveInvite(chatId, null)
    }
  }

  return 'onboarded'
}