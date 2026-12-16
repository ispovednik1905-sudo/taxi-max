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
  if (import.meta.env.VITE_MOCK === 'true') {
    return Promise.resolve({
      initData: 'mock=true&auth_date=1&hash=mock',
      initDataUnsafe: {
        user: {
          id: 42,
          first_name: 'Тест',
          username: 'test_user',
        },
        chat: {
          id: 77,
          type: 'CHAT',
        },
      },
      ready: () => undefined,
      close: () => undefined,
    })
  }
  if (window.WebApp) {
    window.WebApp.ready?.()
    return Promise.resolve(window.WebApp)
  }
  return new Promise((resolve) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-max-web-app]',
    )
    if (existingScript) {
      existingScript.addEventListener('load', () => {
        window.WebApp?.ready?.()
        resolve(window.WebApp ?? null)
      }, { once: true })
      existingScript.addEventListener('error', () => resolve(null), { once: true })
      return
    }

    const script = document.createElement('script')
    script.dataset.maxWebApp = 'true'
    script.src = 'https://static.max.ru/web-app/max-web-app.js'
    script.async = true
    script.addEventListener('load', () => {
      window.WebApp?.ready?.()
      resolve(window.WebApp ?? null)
    }, { once: true })
    script.addEventListener('error', () => resolve(null), { once: true })
    document.head.append(script)
  })
}
