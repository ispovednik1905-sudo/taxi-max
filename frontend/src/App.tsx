import { useEffect, useState, type FormEvent } from 'react'
import { loadMaxBridge, type MaxWebApp } from './max-bridge'
import './App.css'

type ServiceType = 'taxi' | 'buy_deliver' | 'delivery' | 'sober_driver'

const serviceLabels: Record<ServiceType, string> = {
  taxi: 'Заказ такси',
  buy_deliver: 'Купить и привести',
  delivery: 'Доставка',
  sober_driver: 'Трезвый водитель',
}

function App() {
  const [bridge, setBridge] = useState<MaxWebApp | null>(null)
  const [type, setType] = useState<ServiceType>('taxi')
  const [fromAddress, setFromAddress] = useState('')
  const [fromDistrict, setFromDistrict] = useState('')
  const [toAddress, setToAddress] = useState('')
  const [toDistrict, setToDistrict] = useState('')
  const [whatToBuy, setWhatToBuy] = useState('')
  const [whatToDeliver, setWhatToDeliver] = useState('')
  const [phone, setPhone] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    loadMaxBridge().then(setBridge)
  }, [])

  const username = bridge?.initDataUnsafe.user?.username ?? ''
  const needsFrom = type !== 'buy_deliver'
  const needsTo = type !== 'buy_deliver'
  const needsDestination = type === 'buy_deliver'
  const isMock = import.meta.env.VITE_MOCK === 'true'

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (isMock) {
      setSubmitting(true)
      setMessage('')
      window.setTimeout(() => {
        setSubmitting(false)
        setMessage('Заявка отправлена (тестовый режим)')
      }, 500)
      return
    }

    if (!bridge?.initData) {
      setMessage('MAX Bridge не загрузился. Откройте приложение из бота.')
      return
    }

    setSubmitting(true)
    setMessage('')
    try {
      const response = await fetch(`${import.meta.env.VITE_API_HOST || ''}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          initData: bridge.initData,
          type,
          fromAddress: needsFrom ? fromAddress : undefined,
          fromDistrict: needsFrom ? fromDistrict : undefined,
          toAddress: needsTo || needsDestination ? toAddress : undefined,
          toDistrict: needsTo || needsDestination ? toDistrict : undefined,
          whatToBuy: type === 'buy_deliver' ? whatToBuy : undefined,
          whatToDeliver: type === 'delivery' ? whatToDeliver : undefined,
          phone,
        }),
      })
      const result = await response.json()
      if (!response.ok) {
        if (result.code === 'group_required') {
          throw new Error(
            'Заявка создаётся только из группы или канала. Откройте приложение из нужного канала (кнопка «Открыть приложение» или «Создать заявку») и отправьте заявку ещё раз.',
          )
        }
        throw new Error(result.error || 'Не удалось создать заявку')
      }

      setMessage(result.published ? 'Заявка опубликована' : 'Не удалось опубликовать заявку в чат')
      window.setTimeout(() => bridge.close?.(), 700)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось создать заявку')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main>
      <header>
        <h1>Новая заявка</h1>
        {username && <p className="username">@{username}</p>}
      </header>
      <form onSubmit={handleSubmit}>
        <label>
          Тип услуги
          <select value={type} onChange={(event) => setType(event.target.value as ServiceType)}>
            {Object.entries(serviceLabels).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </label>

        {needsFrom && (
          <>
            <label>
              Адрес откуда
              <input value={fromAddress} onChange={(event) => setFromAddress(event.target.value)} required />
            </label>
            <label>
              Район откуда
              <input value={fromDistrict} onChange={(event) => setFromDistrict(event.target.value)} required />
            </label>
          </>
        )}

        {(needsTo || needsDestination) && (
          <>
            <label>
              {needsDestination ? 'Куда доставить' : 'Адрес куда'}
              <input value={toAddress} onChange={(event) => setToAddress(event.target.value)} required />
            </label>
            <label>
              {needsDestination ? 'Район доставки' : 'Район куда'}
              <input value={toDistrict} onChange={(event) => setToDistrict(event.target.value)} required />
            </label>
          </>
        )}

        {type === 'buy_deliver' && (
          <label>
            Что купить
            <textarea value={whatToBuy} onChange={(event) => setWhatToBuy(event.target.value)} required />
          </label>
        )}

        {type === 'delivery' && (
          <label>
            Что доставляется
            <textarea
              value={whatToDeliver}
              onChange={(event) => setWhatToDeliver(event.target.value)}
              required
            />
          </label>
        )}

        <label>
          Телефон
          <input
            type="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            pattern="[+0-9][0-9 ()+-]{4,29}"
            required
          />
        </label>

        <button type="submit" disabled={submitting || !bridge}>
          {submitting ? 'Отправка...' : 'Опубликовать заявку'}
        </button>
        {message && <p className="status" role="status">{message}</p>}
      </form>
    </main>
  )
}

export default App
