export type MaxWebAppUser = {
  id: number
  first_name: string
  last_name?: string
  username?: string
}

export type MaxWebAppChat = {
  id: number
  type: 'DIALOG' | 'CHAT' | 'CHANNEL'
}

export type MaxWebApp = {
  initData: string
  initDataUnsafe: {
    user?: MaxWebAppUser
    chat?: MaxWebAppChat
  }
  ready?: () => void
  close?: () => void
}

declare global {
  interface Window {
    WebApp?: MaxWebApp
  }
}

export function loadMaxBridge(): Promise<MaxWebApp | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  if (window.WebApp) {
    window.WebApp.ready?.()
    return Promise.resolve(window.WebApp)
  }
  return new Promise((resolve) => {
    const script = document.querySelector<HTMLScriptElement>('script[src]')
    if (script) {
      script.addEventListener('load', () => {
        window.WebApp?.ready?.()
        resolve(window.WebApp ?? null)
      }, { once: true })
      script.addEventListener('error', () => resolve(null), { once: true })
    } else {
      resolve(null)
    }
  })
}
