# Такси Иван

Mini App в MAX для создания заявок такси, покупки/доставки, доставки и вызова трезвого водителя.

## Структура

- `backend/` — Fastify, PostgreSQL и Bot API MAX
- `frontend/` — React/Vite Mini App и Bridge MAX
- `deploy/nginx/` — production-конфигурация nginx (`taxi-max.conf`)
- `deploy/systemd/` — production systemd-unit backend с песочницей
- `deploy/backup/` — скрипт и таймер ежедневного `pg_dump`
- `docker-compose.yml` — локальный PostgreSQL

## Изоляция на сервере

Приложение «Такси Иван» занимает собственные ресурсы, чтобы не конфликтовать с другими приложениями на этом сервере:

- код: `/opt/taxi-max`, статика: `/var/www/taxi-max/app`
- пользователь и группа: `taxi-max`
- systemd: `taxi-max-backend.service` (с `ProtectSystem=strict`, `PrivateTmp`, `NoNewPrivileges`)
- порт backend: `127.0.0.1:3000`
- PostgreSQL: база `taxi_max`, роль `taxi_user`
- nginx: отдельный сайт `/etc/nginx/sites-available/taxi-max.conf` (домен `kilocloud.ru`)
- резервные копии: `/var/backups/taxi-max`, таймер `taxi-max-backup.timer` (ежедневно 03:30, хранение 14 дней)
- секреты: только в `/opt/taxi-max/backend/.env` (права `600`, в git не хранятся)

Новые приложения размещать с другими именами/портом/базой/сайтом nginx и отдельным system-пользователем; этот репозиторий и сервис не переиспользовать.

## Подготовка

Создать `.env` backend из `.env.example` и заполнить production-значения:

```env
MAX_BOT_TOKEN=
MAX_WEBHOOK_SECRET=
MAX_BOT_PUBLIC_NAME=
DATABASE_URL=postgres://taxi_user:taxi_password@127.0.0.1:5432/taxi_max
PORT=3000
MINI_APP_URL=https://example.com/app/
```

`MAX_BOT_PUBLIC_NAME` — публичное имя бота, которое используется в deep-link `https://max.ru/<bot>?startapp=<chat_id>` для кнопок «Открыть приложение» и «Создать заявку». URL Mini App задается в кабинете бота.

`MAX_WEBHOOK_SECRET` должен содержать от 5 до 256 символов из `A-Z`, `a-z`, `0-9`, `_` и `-`.

## Публикация в чат

Бот узнает о группах и каналах из webhook-событий `bot_added` и `bot_removed`. Для каждого чата сохраняются `chat_id`, тип, название, право `write` и дата удаления. При публикации заявки запись по паре `(order_id, chat_id)` создается один раз, поэтому повторный запуск не отправляет дубль; неуспешные отправки можно повторить.

Заявка публикуется только в тот чат, из которого пользователь пришёл: `chat_id` и тип чата берутся из проверенного `initData`. MAX открывает Mini App по кнопке из канала в контексте личного диалога с ботом, поэтому кнопки «Открыть приложение» и «Создать заявку» в каналах — это deep-link `https://max.ru/<bot>?startapp=<chat_id>`: из подписанного `start_param` backend получает `chat_id` канала и публикует заявку туда, если канал есть в `chats` с `active = TRUE`, `can_write = TRUE` и типом не `DIALOG`. Если Mini App открыт из личного диалога без валидной метки канала, backend отвечает `400` с кодом `group_required`, заявка не создаётся, а Mini App показывает подсказку открыть приложение из группы или канала. Если исходный чат не найден в БД или бот не может в него писать, попытка отправки всё равно выполняется, а при ошибке заявка сохраняется со статусом `failed`.

Требования MAX: бот должен быть добавлен в группу и иметь право `write` (в канале — администратор с `write`); `update_types` подписки должен включать `bot_added`, `bot_removed`, `bot_started`, `message_created`.

### Приветствие в новой группе

После события `bot_added` backend отправляет в чат сообщение «Как пользоваться приложением» с кнопкой-ссылкой `https://max.ru/<bot>?startapp=<chat_id>` и закрепляет его (`PUT /chats/{chatId}/pin`). Если у чата есть ссылка-приглашение, бот дополнительно отправляет сообщение со ссылкой и кнопкой «Пригласить». Повторный `bot_added` не создаёт дубли: факт приветствия хранится в `chats.onboarded_at`, при `bot_removed` сбрасывается. Для закрепления нужны права `write` и `pin_message` (вместе с `read_all_messages`).

## Локальный запуск

```bash
docker compose up -d postgres

cd backend
npm install
npm run migrate
npm run dev

cd ../frontend
npm install
cp .env.example .env
npm run dev
```

Для проверки интерфейса без реального MAX-аккаунта:

```bash
cd frontend
npm run dev-mock
```

Production frontend собирается в `/app/` из-за `base: '/app/'`:

```bash
cd frontend
npm install
npm run build
```

Production backend:

```bash
cd backend
npm install
npm run build
npm run migrate
npm start
```

## Проверка initData

Frontend передает backend полную строку `window.WebApp.initData`. Backend проверяет подпись алгоритмом MAX:

```text
secretKey = HMAC_SHA256(key="WebAppData", data=BOT_TOKEN)
hash = HMAC_SHA256(key=secretKey, data=sorted("key=value\n"))
```

Проверяются срок `auth_date`, подпись и наличие пользователя/чата. `initDataUnsafe` используется только для отображения username и не является источником доверенного `chat_id`.

## Регистрация webhook

После настройки публичного HTTPS-домена на порту 443:

```bash
curl -X POST "https://platform-api2.max.ru/subscriptions" \
  -H "Authorization: $MAX_BOT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com/webhook",
    "secret": "YOUR_WEBHOOK_SECRET",
    "update_types": ["message_created", "bot_started", "bot_added", "bot_removed"]
  }'
```

Webhook должен проверить заголовок `X-Max-Bot-Api-Secret` и отвечать HTTP 200.

Заявка публикуется с `format: html`: телефон и адреса экранируются, клиент указывается упоминанием `<a href="max://user/<user_id>">Имя Фамилия</a>` из профиля MAX, поэтому ссылка на профиль работает даже без `@username`.

## Проверка публикации

```bash
curl http://127.0.0.1:3000/healthz
```

Полный цикл дополнительно требует реального bot token, публичного домена и тестовой группы. Приложение сохраняет заявку до попытки публикации в MAX; при ошибке API запись остается в PostgreSQL со статусом `failed`.
