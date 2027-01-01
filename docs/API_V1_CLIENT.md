# API v1 — документация для разработчика приложения

API для мобильного (и любого другого) клиента проекта сети listvpn: FGN, BatmanVPN и т. д.
Один и тот же API у всех проектов; проект определяется по домену, на который идёт запрос.

Все запросы и ответы — JSON (`Content-Type: application/json`). Даты — UTC в формате `2030-01-01T00:00:00Z`.
Суммы — в рублях (число, может быть дробным). Трафик — в байтах.

---

## 1. Адрес API

| Вариант | `BASE` | Нужен `X-Project`? |
|---|---|---|
| **Домен мини-приложения проекта** (основной) | `https://<домен мини-приложения>/api/v1` | нет — проект берётся из домена |
| **Отдельный домен API** (если владелец его настроил) | `https://<домен API>` (без `/api/v1`) | да, `X-Project: <id проекта>` |

Для FGN: `BASE = https://app.blin4ick.cc/api/v1`.

Проверка, что API живо (токен не нужен):

```bash
curl https://app.blin4ick.cc/api/v1/tariffs
```

---

## 2. Заголовки

| Заголовок | Значение | Когда |
|---|---|---|
| `Authorization` | `Bearer <access_token>` | все методы, помеченные «токен» |
| `X-App-Key` | ключ приложения из панели (Настройки → «Приложение (API)») | если в панели включено «Требовать ключ». С ключом не нужна капча при входе по почте. Неверный ключ → `401 app_key_invalid`, даже если ключ не обязателен |
| `X-HWID` | постоянный id устройства: 8–128 символов `[A-Za-z0-9._:-]` | `GET /subscription` — без него не придёт `config` |
| `X-Device-OS` | `iOS`, `Android`, `Windows`… | необязательно, для списка устройств |
| `X-Device-OS-Version` | `17.5` | необязательно |
| `X-Device-Model` | `iPhone 15` | необязательно |
| `X-Project` | `fgn`, `batman`… | только на отдельном домене API |

`X-HWID` генерируйте один раз при установке приложения и храните (Keychain / EncryptedSharedPreferences). Смена HWID = новое устройство, оно займёт ещё один слот.

---

## 3. Авторизация

### 3.1 Схема

1. Получить пару токенов: `POST /auth/token` (по `initData` Telegram или по билету из входа по почте).
2. Слать запросы с `Authorization: Bearer <access_token>`.
3. `access_token` живёт **15 минут**. На `401 token_expired` — `POST /auth/refresh`, повторить запрос.
4. `refresh_token` живёт **30 дней** и продлевается при каждом обновлении, но не дольше **90 дней** с момента входа. Потом — войти заново.

Одновременно у пользователя до **10** живых сессий (устройств); при входе на 11-м самая старая завершается.

### 3.2 Вход по почте (мобильное приложение)

**Шаг 1. Отправить код**

```http
POST {BASE}/auth/email/send
{"email": "user@mail.ru", "captcha_token": null}
```

```json
{"ok": true, "resend_after": 60, "code_ttl": 600}
```

- `resend_after` — через сколько секунд можно запросить код повторно; `code_ttl` — сколько живёт код.
- `captcha_token` нужен, только если в панели включена капча и запрос идёт **без** `X-App-Key`.
- Лимиты: 3 кода за 5 минут на пару почта+IP, 10 в час; при превышении `429`.

**Шаг 2. Проверить код**

```http
POST {BASE}/auth/email/verify
{"email": "user@mail.ru", "code": "123456", "ref": "123"}
```

```json
{"session_token": "lt_...", "expires_in": 600, "is_new_user": true}
```

- `ref` — реферальный код (id пригласившего), необязательно; учитывается только при создании нового аккаунта.
- `session_token` — одноразовый билет на 10 минут. Сразу обменяйте его на токены (шаг 3).

**Шаг 3. Получить токены**

```http
POST {BASE}/auth/token
{"session_token": "lt_..."}
```

### 3.3 Вход через Telegram (мини-приложение)

```http
POST {BASE}/auth/token
{"init_data": "<Telegram.WebApp.initData>"}
```

`initData` можно передать и заголовком `X-Telegram-Init-Data`. Он должен быть не старше **1 часа** и подписан ботом **этого** проекта.

### 3.4 Ответ с токенами

`/auth/token` и `/auth/refresh` отвечают одинаково:

```json
{
  "access_token": "bv1.eyJ1Ijo...",
  "token_type": "Bearer",
  "expires_in": 900,
  "refresh_token": "Xk2pQ...",
  "refresh_expires_in": 2592000
}
```

### 3.5 Обновление токена

```http
POST {BASE}/auth/refresh
{"refresh_token": "Xk2pQ..."}
```

Ответ — **новая** пара. Сохраните обе: старый `refresh_token` после этого недействителен.
Повторное использование старого `refresh_token` считается кражей: сессия завершается (`401 refresh_reused`), нужно входить заново.

> Обновляйте токен из одного места. Если два параллельных запроса одновременно вызовут refresh с одним токеном, второй убьёт сессию. Пример правильной очереди — в разделе 9.

### 3.6 Выход

```http
POST {BASE}/auth/logout                    → {"ok": true, "revoked": 1}
POST {BASE}/auth/logout?all_sessions=true  → {"ok": true, "revoked": 3}
```

### 3.7 Ошибки входа

| HTTP | `code` | Что значит |
|---|---|---|
| 400 | `credentials_missing` | не передан ни `init_data`, ни `session_token` |
| 400 | `bad_email` | некорректный email |
| 401 | `code_invalid` | неверный или истёкший код из письма |
| 401 | `session_invalid` | билет `lt_…` истёк, уже использован или от другого проекта |
| 401 | `init_data_invalid` | подпись `initData` не сходится (не тот бот / подделка) |
| 401 | `init_data_expired` | `initData` старше часа — переоткрыть мини-приложение |
| 401 | `refresh_invalid` | refresh-токен неизвестен или истёк — войти заново |
| 401 | `refresh_reused` | старый refresh использован повторно — сессия завершена |
| 403 | `account_banned` | аккаунт заблокирован |
| 429 | `rate_limited` | подождать `retry_after_seconds` |

---

## 4. Список методов

| Метод | Путь | Токен | Что делает |
|---|---|---|---|
| POST | `/auth/email/send` | — | код на почту |
| POST | `/auth/email/verify` | — | проверить код → билет `session_token` |
| POST | `/auth/token` | — | вход → токены |
| POST | `/auth/refresh` | — | обновить токены |
| POST | `/auth/logout` | да | выход |
| GET | `/users/me` | да | профиль |
| POST | `/users/me/terms` | да | принять оферту (без этого оплата недоступна) |
| GET | `/subscription` | да | подписка, ключи (`config`), трафик, статистика сетей |
| POST | `/subscription/resync` | да | перевыпустить ключ («не работает») |
| GET | `/tariffs` | — | тарифы |
| POST | `/purchases/yookassa/create` | да | купить / продлить тариф |
| POST | `/purchases/hwid-slot/create` | да | докупить слоты устройств |
| GET | `/purchases/{id}/status` | да | статус оплаты |
| GET | `/family` | да | семья: устройства, гости, лимит |
| POST | `/family/invite` | да | код и ссылка приглашения |
| POST | `/family/join` | да | вступить в семью по коду |
| DELETE | `/family/members/{user_id}` | да | владелец удаляет гостя |
| DELETE | `/family/members/me` | да | гость выходит сам (то же: `POST /family/leave`) |
| DELETE | `/family/devices/{device_id}` | да | отвязать устройство |
| GET | `/referrals/me` | да | реферальная ссылка и статистика |
| POST | `/referrals/withdrawals` | да | заявка на вывод |
| GET | `/tasks` | да | задания |
| POST | `/tasks/{id}/claim` | да | забрать награду |
| POST | `/telemetry/sessions` | да | отметка «VPN подключён» |
| GET | `/app/config` | — | ссылки (поддержка, оферта, политика), способы оплаты, лимиты, разделы |
| GET | `/legal/{offer\|terms\|privacy}` | — | текст документа |
| GET | `/tariffs/full` | необяз. | тарифы: устройства, цена доп. устройства, лимиты, белые списки, доступность |
| POST | `/purchases/quote` | да | расчёт суммы на сервере |
| POST | `/purchases` | да | купить / продлить / добавить устройства (HWID-слоты) |
| GET | `/purchases`, `/purchases/{id}` | да | история и одна покупка |
| POST | `/purchases/{id}/cancel`, `/purchases/{id}/reopen` | да | отменить / открыть оплату снова |
| GET | `/referrals/me/full`, `/referrals/levels` | да | уровень, ставка, прогресс, заработок за месяц, условия |
| GET | `/referrals/withdrawals` | да | история выводов и статусы |
| POST | `/family/invites` | да | пригласить по email / Telegram |
| GET | `/family/invites`, `/family/invites/incoming` | да | отправленные / полученные приглашения |
| POST | `/family/invites/{id}/resend`, `/accept`, `/decline` | да | повторить / принять / отклонить |
| DELETE | `/family/invites/{id}` | да | отменить приглашение |
| GET | `/tasks/full`, `/tasks/rules` | да | задания с типом, сроком, прогрессом и правилами зачёта |
| GET | `/servers` | да | каталог серверов, рекомендованный сервер |
| POST/DELETE | `/servers/{id}/favorite`, PUT `/servers/favorites` | да | избранные серверы |
| GET | `/subscription/sync` | да | статусы синхронизации, `config_version`, когда повторить |
| GET | `/account` | да | способы входа |
| POST | `/auth/telegram/start`, `/auth/telegram/poll` | — | вход через Telegram (подтверждение в боте) |
| POST | `/account/telegram/link/start`, `/link/complete` | да | привязать Telegram |
| POST | `/account/email/send`, `/account/email/verify` | да | привязать / сменить email |
| DELETE | `/account/email`, `/account/telegram` | да | отвязать способ входа |
| POST | `/auth/recovery` | — | восстановление доступа по почте |
| GET / DELETE | `/auth/sessions`, `/auth/sessions/{id}` | да | активные сессии |
| POST | `/auth/sessions/revoke-others` | да | завершить остальные сессии |

Подробно о новых методах — раздел 12.

Методы с деньгами и наградами (покупки, вывод, `claim`, приглашение и вступление в семью) у пользователей Telegram могут требовать подписки на канал проекта — тогда `403 channel_required` (см. раздел 8).

---

## 5. Профиль и подписка

### GET /users/me

```json
{
  "id": 123,
  "telegram_id": 555000111,
  "telegram_username": "ivan",
  "email": "ivan@mail.ru",
  "registered_at": "2026-01-01T10:00:00Z",
  "terms_accepted": true,
  "is_banned": false,
  "family_role": "owner",
  "project": {"id": "fgn", "name": "FGN"}
}
```

- `telegram_id` / `telegram_username` — `null` у аккаунтов, созданных по почте; `email` — `null` у аккаунтов Telegram без почты.
- `family_role`: `owner` (есть платная подписка или гости) | `member` (гость чужой семьи) | `none`.
- Заблокированный пользователь тоже получает ответ (`is_banned: true`).

### POST /users/me/terms

Тело не нужно. Отмечает согласие с офертой и политикой конфиденциальности. Ответ — как `GET /users/me`.
Показывайте экран согласия, пока `terms_accepted: false`; без него покупки отвечают `403 terms_not_accepted`.

### GET /subscription

Заголовок `X-HWID` обязателен, чтобы получить ключи.

```json
{
  "state": "active",
  "status": "active",
  "expires_at": "2030-01-01T00:00:00Z",
  "subscription_url": "https://sub.example.com/hIeb",
  "retry_after_seconds": null,
  "config": "vless://...#NL\nvless://...#DE",
  "config_error": null,
  "traffic": {"used_bytes": 134217728000, "limit_bytes": 0, "whitelist_active": true},
  "network_stats": {"lte_days": 12, "wifi_days": 17, "period_days": 30}
}
```

| Поле | Описание |
|---|---|
| `state` / `status` | одно и то же, см. таблицу ниже |
| `expires_at` | когда кончится подписка |
| `subscription_url` | ссылка подписки для импорта в сторонние клиенты (Happ, v2rayNG…); `null` при `provisioning` |
| `retry_after_seconds` | при `provisioning` — через сколько секунд повторить запрос |
| `config` | ключи подключения открытым текстом, по строке на сервер (`vless://…`, имя сервера после `#`) |
| `config_error` | почему `config` = `null` при `active`, см. ниже |
| `traffic.used_bytes` | израсходовано; `null` — не удалось узнать |
| `traffic.limit_bytes` | лимит; `0` — без лимита; `null` — не удалось узнать |
| `traffic.whitelist_active` | в подписке есть обход белых списков |
| `network_stats` | сколько дней из последних `period_days` VPN был включён через мобильную сеть / Wi-Fi (по телеметрии с полем `network`) |

| `state` | Что показать |
|---|---|
| `active` | подписка работает |
| `provisioning` | ключ выдаётся / перевыпускается; повторить через `retry_after_seconds` (обычно 3–5 с) |
| `expired` | срок истёк — предложить продление |
| `disabled` | подписка или аккаунт заблокированы |

`config` приходит только при `active` и только с `X-HWID`. При первом запросе с новым HWID устройство регистрируется в подписке и занимает слот.

| `config_error` | Что делать |
|---|---|
| `hwid_required` | не передан `X-HWID` |
| `hwid_limit_reached` | все слоты заняты: отвязать устройство (`DELETE /family/devices/{id}`) или докупить слот |
| `unavailable` | VPN-панель не ответила — повторить позже |

Нет ни одной подписки → `404 no_subscription`. Гость семьи получает подписку владельца.
Ключи кэшируются на сервере до 2 минут; запрашивать `/subscription` при каждом подключении можно.

### POST /subscription/resync

Кнопка «Ключ не работает». Тело не нужно. Ответ `202` — объект как у `GET /subscription`, обычно `state: "provisioning"`.
Дальше опрашивайте `GET /subscription` каждые `retry_after_seconds`, пока не придёт `active` с новым `config`.

Ошибки: `403 family_member` (перевыпускает владелец), `403 subscription_disabled`, `409 subscription_expired`, `404 no_subscription`, `429` (не больше 5 раз за 10 минут).

---

## 6. Тарифы и оплата

### GET /tariffs

Без токена.

```json
[
  {"code": "m1",  "title": "1 месяц",    "price": 180,  "currency": "RUB", "period_days": 30},
  {"code": "m3",  "title": "3 месяца",   "price": 470,  "currency": "RUB", "period_days": 90},
  {"code": "m6",  "title": "6 месяцев",  "price": 900,  "currency": "RUB", "period_days": 180},
  {"code": "m12", "title": "12 месяцев", "price": 1600, "currency": "RUB", "period_days": 365}
]
```

Цены задаются в панели проекта. `price` — за тариф с базовым числом устройств; итоговая сумма с доплатами приходит в ответе на создание платежа.

### POST /purchases/yookassa/create

Купить подписку или продлить действующую на срок тарифа.

```json
{"tariff_code": "m1", "extra_devices": 0, "use_referral_balance": false}
```

| Поле | Описание |
|---|---|
| `tariff_code` | `code` из `/tariffs` |
| `extra_devices` | 0–20, устройства сверх включённых в тариф (за доплату) |
| `use_referral_balance` | оплатить частично или полностью реферальным балансом |

Ответ `201`:

```json
{
  "purchase_id": "a8e42ec625044ca477fc63cd",
  "payment_url": "https://yoomoney.ru/checkout/...",
  "status": "pending",
  "amount": 220,
  "full_price": 220,
  "referral_applied": 0,
  "currency": "RUB"
}
```

- `amount` — сколько платить в ЮKassa; `full_price` — полная цена; `referral_applied` — сколько списано с реф. баланса.
- Откройте `payment_url` во внешнем браузере (или Custom Tabs / SFSafariViewController). После оплаты ЮKassa вернёт пользователя на адрес из панели (Настройки → «Приложение (API)» → адрес возврата, например `fgn://payment?id={payment_id}`).
- Если всё покрыто реф. балансом: `status: "succeeded"`, `payment_url: null` — подписка уже продлена.

Ошибки: `403 terms_not_accepted`, `404 tariff_not_found`, `503 payments_unavailable` (оплата не настроена), `502 payment_error`, `429` (не больше 10 платежей за 10 минут).

### POST /purchases/hwid-slot/create

Докупить слоты устройств к активной **платной** подписке. Гость семьи тоже может — слоты добавятся в общую подписку владельца.

```json
{"count": 1, "months": 1}
```

`count` — 1–10 слотов; `months` — 1, 3, 6 или 12. Ответ — как у `/purchases/yookassa/create`. После оплаты растёт `hwid_limit` (см. `/family`).

Ошибки: `409 no_subscription`, `422 bad_months`, плюс ошибки оплаты выше.

### GET /purchases/{purchase_id}/status

```json
{
  "purchase_id": "a8e42ec625044ca477fc63cd",
  "status": "succeeded",
  "purpose": "subscription",
  "amount": 220,
  "currency": "RUB",
  "payment_url": null,
  "paid_at": "2026-10-31T14:27:20Z",
  "expires_at": "2026-11-30T14:27:20Z"
}
```

- `status`: `pending` | `succeeded` | `failed` | `canceled`.
- `purpose`: `subscription` | `extend` | `devices`.
- `payment_url` — только пока `pending` (можно снова открыть страницу оплаты).
- `expires_at` — новый срок подписки, только при `succeeded`.

Опрашивайте раз в 3–5 секунд, пока `pending` (например, после возврата из браузера). Подписку продлевает уведомление ЮKassa; кроме того, опрос сам перепроверяет платёж в ЮKassa не чаще раза в 10 секунд. После `succeeded` подписка может ещё несколько секунд быть в `provisioning`.

Чужая или несуществующая покупка → `404 purchase_not_found`.

---

## 7. Семья и устройства

Подписку можно разделить с гостями. Лимит устройств общий: устройства владельца и всех гостей вместе.

### GET /family

```json
{
  "role": "owner",
  "is_owner": true,
  "owner": {"user_id": 1, "display_name": "@ivan"},
  "used_hwids": 2,
  "hwid_limit": 3,
  "devices_available": true,
  "devices": [
    {"id": "dev-AAAA1111", "name": "iPhone 15 · 17.5", "platform": "iOS",
     "last_seen_at": "2026-10-31T10:00:00Z", "user_id": 1, "is_mine": true, "can_delete": true}
  ],
  "members": [
    {"user_id": 2, "display_name": "@petr", "used_hwids": 1, "joined_at": "2026-10-31T14:26:45Z"}
  ],
  "max_members": 5,
  "can_invite": true,
  "invite": {"code": "M3HKUXR3", "link": "https://app.blin4ick.cc/family?code=M3HKUXR3"}
}
```

| Поле | Описание |
|---|---|
| `role` | `owner` / `member` / `none`; при `none` списки пустые, `owner` = `null` |
| `used_hwids` / `hwid_limit` | занято / всего слотов на подписку |
| `devices[].id` | HWID устройства — его передают в `DELETE /family/devices/{id}` |
| `devices[].user_id` | чьё устройство (владелец или гость) |
| `devices[].can_delete` | может ли текущий пользователь его отвязать: `true` только у владельца подписки |
| `devices_available` | `false` — список устройств сейчас не получить (панель не ответила) |
| `max_members` | максимум человек в семье |
| `can_invite`, `invite` | только у владельца с платной подпиской; `invite.link` может быть `null`, если у проекта не задан адрес |

### POST /family/invite

Тело необязательно. `{"rotate": true}` — выдать новый код, старый перестанет работать (не чаще 5 раз в час).

```json
{"code": "M3HKUXR3", "invite_link": "https://app.blin4ick.cc/family?code=M3HKUXR3"}
```

Ошибки: `403 family_member`, `409 no_subscription`.

### POST /family/join

```json
{"code": "M3HKUXR3"}
```

Ответ — объект как у `GET /family` (уже с `role: "member"`).

Ошибки: `409 already_in_family` (свой код или уже в этой семье), `409 in_other_family`, `409 has_own_family`, `409 has_own_subscription`, `404 code_not_found`, `400 family_full`, `400 owner_no_subscription`.

### DELETE /family/members/{user_id}

Владелец удаляет гостя. Ответ — как `GET /family`. Ошибки: `403 family_member`, `404 member_not_found`.

### DELETE /family/members/me  (или POST /family/leave)

Гость выходит сам. Ответ: `{"ok": true}`. Ошибка: `409 not_in_family`.

Когда гость уходит или его удаляют, ключ владельца перевыпускается и **все** устройства подписки отвязываются (иначе у ушедшего остался бы рабочий ключ). Приложения получат новый `config` при следующем `GET /subscription`.

### DELETE /family/devices/{device_id}

Отвязать устройство и освободить слот. Только владелец подписки; гость семьи устройства не отвязывает, но может докупить слот. Ответ — как `GET /family`.

Ошибки: `403 family_member`, `404 device_not_found`, `503 devices_unavailable`, `502 device_delete_failed`.

---

## 8. Рефералы, задания, телеметрия

### GET /referrals/me

```json
{
  "invite_link": "https://t.me/fgn_bot?start=ref_123",
  "stats": {"invited": 5, "earned_total": 500, "available_to_withdraw": 100}
}
```

### POST /referrals/withdrawals

```json
{"amount": 100, "method": "crypto", "address": "UQAbc..."}
{"amount": 100, "method": "sbp", "address": "+7 912 345 67 89", "bank": "Т-Банк"}
```

- `amount` — рубли, минимум 100.
- `method` — `crypto` (USDT в сети TON) или `sbp` (СБП на номер телефона).
- `address` — для `crypto`: адрес TON (`UQ…` / `EQ…`) или домен `.ton` / `.t.me`; для `sbp`: российский мобильный, сервер приводит его к виду `+7 9xx xxx xx xx`. Не передан — берётся из прошлой заявки этим же способом.
- `bank` — только для `sbp`: название банка получателя (2–60 символов). Не передан — из прошлой заявки по СБП.

Ответ `201`: `{"id": 42, "status": "pending"}`. Сумма сразу списывается с баланса; заявку обрабатывает команда.

Ошибки: `400 amount_too_small`, `400 insufficient_funds`, `400 address_required`, `400 bad_address`, `400 phone_required`, `400 bank_required`, `422 bad_method`, `429` (не больше 5 за 10 минут).

### GET /tasks

```json
[
  {"id": 1, "title": "Подпишись на канал", "reward_days": 3, "status": "active",
   "progress": 0, "target": 1, "url": "https://t.me/channel"},
  {"id": 2, "title": "Проведи 15 минут в VPN", "reward_days": 1, "status": "completed",
   "progress": 15, "target": 15, "url": null}
]
```

| `status` | Что показать |
|---|---|
| `active` | не выполнено: прогресс `progress / target`, кнопка ведёт на `url` |
| `completed` | выполнено — кнопка «Забрать награду» |
| `claimed` | награда уже получена |

Задания настраиваются в панели. Подписка на канал проверяется только у аккаунтов Telegram.

### POST /tasks/{id}/claim

Тело не нужно. Добавляет `reward_days` к подписке (или создаёт подписку, если её не было) и возвращает объект как `GET /subscription`, обычно в `provisioning`.

Ошибки: `404 task_not_found`, `409 not_completed`, `409 already_claimed`, `409 not_connected` (для заданий «N минут в VPN» сервер не видит подключений в панели), `403 subscription_disabled`, `403 no_renew`, `502 grant_failed`, `429` (не больше 10 за 10 минут).

### POST /telemetry/sessions

Отметка «VPN подключён». Нужна для заданий «проведи N минут в VPN» и для `network_stats`.

```json
{"session_id": "c0a8012e-7c4b-4a5e-9f3a-1b2c3d4e5f60", "node_name": "DE-Frankfurt", "network": "wifi"}
```

- `session_id` — 1–64 символа `[A-Za-z0-9._:-]`, новый UUID на каждое подключение.
- `node_name` — имя сервера (после `#` в строке `config`).
- `network` — необязательно: `wifi` или `lte` (`cellular`, `4g`, `5g` тоже засчитываются как `lte`).

Ответ: `{"ok": true}`.

Когда слать:
- при подключении — с новым `session_id`;
- пока подключено — каждые 1–5 минут с тем же `session_id`;
- при отключении — ещё раз с тем же `session_id`.

Засчитывается время между отметками одной сессии; промежутки больше часа не засчитываются. Лимит — 30 отметок в минуту.

---

## 9. Ошибки

Формат всех ошибок:

```json
{"detail": {"message": "Подписки нет", "code": "no_subscription"}, "error": "Подписки нет"}
```

`message` можно показать пользователю как есть; логику стройте по `code`.

| HTTP | `code` | Что делать |
|---|---|---|
| 401 | `token_expired` | `POST /auth/refresh`, повторить запрос |
| 401 | `token_missing`, `token_invalid`, `session_revoked`, `wrong_project` | войти заново (`/auth/token`) |
| 401 | `app_key_invalid` | ключ приложения отозван или неверный — обновить приложение |
| 403 | `account_banned` | аккаунт заблокирован |
| 403 | `channel_required` | предложить подписаться на канал: `detail.channel_url`, затем повторить |
| 403 | `terms_not_accepted` | показать оферту, `POST /users/me/terms` |
| 404 | `no_subscription` | подписки нет — экран покупки |
| 429 | `rate_limited` | подождать `detail.retry_after_seconds` |
| 503 | `api_disabled` | API приложения выключено в панели |
| 5xx | — | повторить позже |
| прочие 4xx | — | показать `message` |

`wrong_project` — токен выдан другому проекту сети (запрос ушёл не на тот домен или с чужим `X-Project`).

---

## 10. Типовые сценарии

**Первый запуск:** вход (3.2 или 3.3) → `GET /users/me` → если `terms_accepted: false`, экран оферты → `POST /users/me/terms` → `GET /subscription` (с `X-HWID`).

**Подключение:** `GET /subscription` → `state = active` и есть `config` → отдать строки `config` в VPN-ядро (Xray / sing-box) → `POST /telemetry/sessions`.

**Покупка:** `GET /tariffs` → `POST /purchases/yookassa/create` → открыть `payment_url` → вернуться в приложение → опрашивать `GET /purchases/{id}/status` до `succeeded` → опрашивать `GET /subscription` до `active`.

**Не хватает слотов (`hwid_limit_reached`):** показать `GET /family` → владелец отвязывает устройство (`DELETE /family/devices/{id}`) или любой участник докупает слот (`POST /purchases/hwid-slot/create`) → снова `GET /subscription`.

**«Ключ не работает»:** `POST /subscription/resync` → опрашивать `GET /subscription` до `active`.

---

## 11. Готовый клиент (TypeScript / JavaScript)

```ts
const BASE = "https://app.blin4ick.cc/api/v1";
const APP_KEY = "";            // если в панели включено «Требовать ключ»
const HWID = getOrCreateHwid(); // постоянный id устройства

type Tokens = { access_token: string; refresh_token: string };
let tokens: Tokens | null = loadTokens();
let refreshing: Promise<void> | null = null;

class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public detail: any) { super(message); }
}

async function raw(path: string, method = "GET", body?: unknown, auth = true): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-HWID": HWID,
    "X-Device-OS": "Android",
  };
  if (APP_KEY) headers["X-App-Key"] = APP_KEY;
  if (auth && tokens) headers.Authorization = `Bearer ${tokens.access_token}`;
  return fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function refresh(): Promise<void> {
  // все запросы ждут одно и то же обновление
  refreshing ??= (async () => {
    const res = await raw("/auth/refresh", "POST", { refresh_token: tokens!.refresh_token }, false);
    if (!res.ok) { tokens = null; saveTokens(null); throw new ApiError(401, "relogin", "Войдите заново", null); }
    tokens = await res.json(); saveTokens(tokens);
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function api<T = any>(path: string, method = "GET", body?: unknown, auth = true): Promise<T> {
  if (refreshing) await refreshing;
  let res = await raw(path, method, body, auth);
  if (res.status === 401 && auth && tokens) {
    const data = await res.json().catch(() => ({}));
    if (data?.detail?.code !== "token_expired") { tokens = null; saveTokens(null); throw new ApiError(401, "relogin", "Войдите заново", data); }
    await refresh();
    res = await raw(path, method, body, auth);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.detail?.code || "error", data?.detail?.message || "Ошибка", data?.detail);
  return data as T;
}

// вход по почте
export async function emailLogin(email: string, code?: string) {
  if (!code) return api("/auth/email/send", "POST", { email }, false);
  const { session_token } = await api("/auth/email/verify", "POST", { email, code }, false);
  tokens = await api("/auth/token", "POST", { session_token }, false);
  saveTokens(tokens);
}

// дождаться выдачи ключа (после покупки, resync, claim)
export async function waitActive(sub?: any) {
  sub ??= await api("/subscription");
  while (sub.state === "provisioning") {
    await new Promise((r) => setTimeout(r, (sub.retry_after_seconds || 3) * 1000));
    sub = await api("/subscription");
  }
  return sub;
}

// дождаться оплаты
export async function waitPaid(purchaseId: string) {
  for (;;) {
    const p = await api(`/purchases/${purchaseId}/status`);
    if (p.status !== "pending") return p;
    await new Promise((r) => setTimeout(r, 4000));
  }
}
```

`getOrCreateHwid`, `loadTokens`, `saveTokens` — хранение в защищённом хранилище платформы.

---

## 12. Расширенные методы (под макеты приложения)

Все методы ниже — дополнение. Старые методы и поля не менялись. Пути начинаются с `/api/v1`, заголовки те же (раздел 2). Ошибки приходят в общем формате `{"detail": {"message", "code"}}`.

### 12.1 Ссылки и настройки — `GET /app/config`

Токен не нужен. С токеном `max_family_members` считается для этого человека.

```json
{
  "project": {"id": "ovpn", "name": "O-VPN"},
  "links": {
    "support_telegram": "https://t.me/ovpn_support",
    "support_url": "https://ovpn.example/support",
    "terms_url": "https://ovpn.example/legal/offer",
    "offer_url": "https://ovpn.example/legal/offer",
    "privacy_url": "https://ovpn.example/legal/privacy",
    "channel_url": "https://t.me/ovpn_news",
    "site_url": "https://ovpn.example",
    "bot_url": "https://t.me/ovpn_bot"
  },
  "payments": {"provider": "yookassa", "currency": "RUB", "return_url_template": "ovpn://pay/{payment_id}",
    "methods": [{"id": "sbp", "title": "СБП", "enabled": true, "min_amount": 10, "can_save_for_autopay": true}]},
  "limits": {"min_devices": 3, "default_devices": 3, "max_devices": 100, "months": [1, 3, 6, 12],
             "device_addon_months": [1, 3, 6, 12], "max_family_members": 5, "min_withdraw": 2000},
  "features": {"family": true, "referrals": true, "tasks": true, "whitelist": false, "autopay": true,
               "trial": true, "channel_required": false},
  "trial": {"days": 3, "devices": 1, "traffic_gb": 0}
}
```

- Если ссылка не настроена в панели, приходит `null`. В этом случае кнопку не показывайте.
- `methods` — способы оплаты, которые включены в панели. Выбирать способ в приложении не обязательно: страница ЮKassa сама покажет доступные.

**`GET /legal/{offer|terms|privacy}`** — текст документа и ссылка на него: `{"kind", "title", "text", "url"}`.

### 12.2 Тарифы — `GET /tariffs/full`

Токен не обязателен. С токеном приходят персональная цена (`your_price`) и доступность для этого человека.

```json
{"tariffs": [{
  "code": "m6", "title": "6 месяцев", "months": 6, "period_days": 180,
  "price": 900, "price_per_month": 150, "currency": "RUB",
  "base_devices": 3, "extra_device_price_per_month": 40, "device_prices": {},
  "min_devices": 3, "max_devices": 100,
  "traffic_limit_gb": null, "speed_limit_mbps": null, "whitelist_available": false,
  "your_price": {"percent": 10, "price": 810, "full_price": 900},
  "available": true, "unavailable_reason": null, "devices_locked": false
}]}
```

- `price` — цена за пакет из `base_devices` устройств. Каждое устройство сверх пакета стоит `extra_device_price_per_month × месяцы`.
- Точную сумму не считайте на клиенте, берите её из `POST /purchases/quote`.
- `traffic_limit_gb` или `speed_limit_mbps` равны `null` — ограничения нет.
- `unavailable_reason` принимает значения `account_banned`, `no_renew` (продление запрещено администратором) и `subscription_disabled`.
- `devices_locked: true` приходит гостю семьи: он продлевает общую подписку на её число устройств.

### 12.3 Покупки

Один объект запроса используется и для расчёта, и для оплаты:

```json
{"type": "renewal", "months": 6, "devices": 5, "use_referral_balance": true}
```

Поля запроса:

| Поле | Значения |
|---|---|
| `type` | `subscription` (купить) · `renewal` (продлить, срок прибавляется к текущему) · `devices` или `hwid_slots` (добавить устройства к активной платной подписке) |
| `months` или `tariff_code` | срок: 1, 3, 6 или 12 месяцев |
| `devices` | итоговое число устройств (для покупки и продления). Можно вместо него передать `extra_devices` — устройства сверх пакета |
| `extra_devices` | сколько устройств добавить (для `devices` / `hwid_slots`) |
| `use_referral_balance` | частично оплатить реферальным балансом |
| `method` | необязательно: `sbp`, `card` или `sberpay` |

**`POST /purchases/quote`** — сумму считает сервер:

```json
{"type": "renewal", "purpose": "subscription", "months": 6, "devices_total": 5, "extra_devices": 2,
 "base_price": 900, "devices_price": 480, "full_price": 1380, "discount_percent": 10, "discount_amount": 138,
 "price": 1242, "referral_applied": 300, "amount": 942, "currency": "RUB", "min_amount": 10,
 "devices_locked": false, "family_member": false}
```

`amount` — сумма к оплате на странице ЮKassa. Это цена после скидки (`price`) минус списанный реферальный баланс (`referral_applied`).

**`POST /purchases`** → `201` и объект покупки. Тот же объект возвращают `GET /purchases/{id}`, `GET /purchases?limit=20`, `POST /purchases/{id}/cancel` и `POST /purchases/{id}/reopen`:

```json
{"purchase_id": "9f2c…", "type": "renewal", "purpose": "extend", "status": "pending",
 "amount": 942, "currency": "RUB", "referral_applied": 300, "months": 6, "devices": 5, "extra_devices": 2,
 "method": "sbp", "payment_url": "https://yoomoney.ru/checkout/…", "return_deep_link": "ovpn://pay/9f2c…",
 "created_at": "…", "expires_at": "…", "paid_at": null, "error": null,
 "can_reopen": true, "can_cancel": true, "subscription_expires_at": null, "retry_after_seconds": null}
```

Статусы покупки:

| `status` | Что значит |
|---|---|
| `pending` | ждёт оплаты. Откройте `payment_url` во внешнем браузере или в WebView |
| `succeeded` | оплачено. `subscription_expires_at` — новый срок подписки. Если `retry_after_seconds` не null, ключ ещё выдаётся: повторите `GET /subscription` через это число секунд |
| `canceled` | человек отменил покупку или её отменила ЮKassa |
| `expired` | ссылка устарела. Мы держим её 60 минут, затем показываем «Оплатить снова» |
| `failed` | оплата не прошла, причина — в `error` |
| `refunded` | деньги вернули |

Отмена и повторное открытие:

- **`POST /purchases/{id}/cancel`** — только для `pending`. Покупка просто перестаёт считаться ожидающей. Если человек всё же оплатит по старой ссылке, оплата будет засчитана и деньги не потеряются.
- **`POST /purchases/{id}/reopen`** — если ссылка ещё действует, возвращается та же покупка (`200`). Если она истекла, отменена или оплата не прошла, создаётся новая покупка с теми же параметрами (`201`, новый `purchase_id`).

> `expires_at` — наш срок для кнопки «Оплатить снова», а не срок самой ЮKassa. ЮKassa отменяет неоплаченный платёж позже, обычно в течение суток.

### 12.4 Рефералы

**`GET /referrals/me/full`**:

```json
{"invite_link": "https://ovpn.example/r/ivan",
 "level": {"key": "starter", "name": "ROUND 1", "rate": 20, "min_active": 0},
 "rate_percent": 20, "custom_rate": false,
 "next_level": {"key": "spreader", "name": "PUNCHER", "rate": 25, "min_active": 30},
 "progress": {"current": 12, "target": 30, "left": 18, "percent": 40},
 "stats": {"invited": 40, "active": 12, "earned_total": 5300, "earned_month": 900, "available_to_withdraw": 2100},
 "levels": [{"key": "starter", "name": "ROUND 1", "min_active": 0, "rate": 20, "gifts_per_month": 0, "free_month_from_active": null}],
 "active_rule": "активный реферал — приглашённый с действующей платной подпиской (не пробной)",
 "withdraw": {"min_amount": 2000, "methods": ["crypto", "sbp"]}}
```

- `next_level` и `progress` равны `null`, если достигнут последний уровень.
- `custom_rate: true` значит, что ставку человеку задали вручную в панели.

**`GET /referrals/levels`** — только уровни, текущий и следующий.

**`GET /referrals/withdrawals?limit=50`** — история выводов:

```json
{"items": [{"id": 7, "amount": 2500, "method": "sbp", "destination": "+7999…", "bank": "Т-Банк",
  "status": "pending", "status_text": "На рассмотрении", "reject_reason": null, "refunded": false, "tx_hash": null,
  "created_at": "…", "approved_at": null, "processed_at": null}]}
```

Статусы вывода:

| `status` | Текст |
|---|---|
| `pending` | на рассмотрении |
| `approved` | одобрено, ждёт перевода |
| `completed` | выплачено |
| `rejected` | отклонено, причина в `reject_reason`. При `refunded: true` деньги вернулись на баланс |

### 12.5 Семья: приглашение по email или Telegram

Старый способ (`POST /family/invite`: код и ссылка) работает как раньше. Новый способ — именное приглашение с подтверждением.

**`POST /family/invites`** — передайте одно поле: `{"email": "a@b.ru"}`, `{"telegram_username": "@name"}` или `{"telegram_id": 123}`. Ответ `201`:

```json
{"id": 12, "status": "pending", "target_kind": "telegram", "target": "@name", "delivery": "telegram",
 "sends": 1, "created_at": "…", "sent_at": "…", "expires_at": "…", "answered_at": null,
 "invite_link": "https://…", "can_resend": true, "can_cancel": true}
```

- `delivery` — как доставили приглашение:
  - `email` — письмо;
  - `telegram` — сообщение бота с кнопками «Принять» и «Отклонить»;
  - `none` — человек ещё не запускал бота или почта не настроена. Покажите `invite_link`, чтобы им можно было поделиться.
- Приглашение действует 7 дней.
- Ожидающие приглашения занимают места в семье.
- Ошибки: `self_invite`, `invite_exists`, `already_member`, `family_full`, `family_member` (гость не приглашает), `no_subscription`, `bad_email`, `bad_username`.

Методы владельца:

- **`GET /family/invites`** — приглашения за 30 дней и все ожидающие: `{"items": [...], "pending": 2, "ttl_days": 7}`.
- **`POST /family/invites/{id}/resend`** — отправить повторно. Срок снова становится 7 дней; можно продлить и истёкшее приглашение. Не чаще 3 раз в час.
- **`DELETE /family/invites/{id}`** — отменить приглашение.

Методы приглашённого:

- **`GET /family/invites/incoming`** — приглашения на его email, Telegram ID или username, с именем владельца (`owner.display_name`).
- **`POST /family/invites/{id}/accept`** — вступить в семью. Проверки те же, что у `POST /family/join`. В ответе есть `config_retry_after_seconds` — через сколько секунд обновить подписку.
- **`POST /family/invites/{id}/decline`** — отклонить.

Статусы приглашения: `pending`, `accepted`, `declined`, `canceled`, `expired`.

### 12.6 Задания — `GET /tasks/full`

```json
{"items": [{
  "id": 2, "code": "vpn_15m", "type": "vpn_minutes", "title": "Проведи 15 минут в VPN", "description": "…", "url": null,
  "status": "active", "available": true, "unavailable_reason": null,
  "progress": {"current": 7, "target": 15, "unit": "minutes", "percent": 46},
  "reward": {"days": 1, "status": "locked"},
  "starts_at": null, "ends_at": "2027-01-10T00:00:00Z", "remaining_seconds": 86400, "repeat": "once",
  "rules": {"…": "см. vpn_rules"}
}], "vpn_rules": {"…": "…"}}
```

Поля задания:

| Поле | Значения |
|---|---|
| `type` | `channel` · `vpn_minutes` · `referrals` · `manual` |
| `progress.unit` | `minutes` · `referrals` · `subscription` · `steps` |
| `reward.status` | `locked` (ещё не выполнено) · `available` (можно забрать через `POST /tasks/{id}/claim`) · `claimed` (уже забрано) |
| `unavailable_reason` | `not_started` · `expired` · `telegram_required` · `channel_not_configured` · `subscription_disabled` · `no_renew` |
| `ends_at` | `null`, если задание бессрочное; тогда и `remaining_seconds` равен `null` |

**Правила зачёта VPN** (`vpn_rules`, также `GET /tasks/rules`):

```json
{"unit": "minutes", "counting": "active_time",
 "heartbeat_interval_seconds": {"min": 60, "max": 300, "recommended": 120},
 "max_gap_seconds": 3600, "new_session_starts_from_zero": true,
 "parallel_sessions": "not_summed", "distinct_days_required": false, "distinct_servers_required": false,
 "modes_counted": ["tun", "proxy"], "networks_counted": ["wifi", "lte"], "claim_requires_panel_connection": true}
```

Как считается время:

- Засчитывается время между отметками `POST /telemetry/sessions`.
- Если разрыв между отметками больше `max_gap_seconds`, он не засчитывается.
- Переподключение с тем же `session_id` продолжает сессию. С новым `session_id` начинается новая сессия; разрыв до неё не засчитывается.
- Два устройства одновременно не удваивают время.
- Режим TUN или Proxy на зачёт не влияет. Передавайте его в новом поле `mode` (`"tun"` или `"proxy"`) у `POST /telemetry/sessions` — оно нужно для статистики.

### 12.7 Серверы — `GET /servers`

Каталог серверов из подписки этого человека. Гость семьи получает серверы подписки владельца.

```json
{"items": [{
  "id": "3f1c…", "proxy_name": "🇩🇪 Германия · Франкфурт", "display_name": "Германия · Франкфурт",
  "country_code": "DE", "country": "Германия", "city": "Франкфурт", "flag": "🇩🇪", "region": "europe",
  "available": true, "status_known": true, "load": {"users_online": 12}, "latency_ms": null,
  "ping_target": {"host": "de.example.com", "port": 443}, "tags": [], "favorite": true, "order": 0
}],
 "recommended_id": "3f1c…",
 "best_server_rule": {"strategy": "lowest_latency", "exclude_unavailable": true, "prefer_favorites_within_ms": 20,
                      "fallback": "recommended_id", "retest_interval_seconds": 300, "description": "…"},
 "config_version": "a1b2c3d4e5f60718"}
```

Поля сервера:

- `id` — стабильный идентификатор: uuid хоста в панели. Он не меняется, если сервер переименовали.
- `proxy_name` — имя прокси в конфиге Mihomo (то, что сейчас видит клиент). По нему сопоставляйте каталог с конфигом.
- `region` принимает значения `europe`, `cis`, `asia`, `america`, `oceania`, `africa` или `other`.
- `tags` может содержать `whitelist` — это сервер для белых списков.
- `latency_ms` всегда `null`. Задержка у каждого человека и сети своя, поэтому её меряет клиент: TCP-подключением к `ping_target` или URL-тестом Mihomo.

Как выбирать «лучший» сервер:

1. Взять серверы с `available: true`.
2. Выбрать сервер с минимальной задержкой.
3. При разнице до 20 мс предпочесть избранный.
4. Если измерить не удалось, взять `recommended_id` — сервер с наименьшей нагрузкой.

Избранное:

- `POST /servers/{id}/favorite` — добавить сервер.
- `DELETE /servers/{id}/favorite` — убрать сервер.
- `PUT /servers/favorites` `{"ids": [...]}` — заменить весь список.

### 12.8 Синхронизация подписки

**`GET /subscription/sync`** — лёгкий опрос «изменилось ли что-то», без ключей:

```json
{"subscription_state": "active",
 "sync": {"state": "idle", "reason": null, "attempts": 0, "last_error": null, "since": "…"},
 "reissue": {"state": "done", "requested_at": "…", "finished_at": "…"},
 "config_version": "a1b2c3d4e5f60718", "retry_after_seconds": null, "family_role": "owner"}
```

| Поле | Значения |
|---|---|
| `subscription_state` | `none` · `provisioning` · `active` · `expired` · `disabled` |
| `sync.state` | `idle` (всё применено) · `queued` / `running` (изменения уходят в панель) · `failed` (последняя попытка не удалась, повтор будет автоматически; текст в `last_error`) |
| `reissue` | последний перевыпуск ключа (`POST /subscription/resync`): `queued`, `running`, `done` или `failed` |
| `config_version` | поколение конфигурации. Меняется при перевыпуске ключа, смене срока или лимита устройств, заморозке, изменении состава семьи и блокировке |
| `retry_after_seconds` | когда безопасно повторить запрос, пока идёт синхронизация. Дублируется в заголовке `Retry-After` |

Как опрашивать:

- Обновляйте конфиг, только когда изменился `config_version`.
- Ответ содержит `ETag`. Если передать его в `If-None-Match`, сервер вернёт `304` без тела, пока ничего не изменилось.

Те же данные теперь есть в `GET /subscription`: поля `sync_status` и `config_version`.

После оплаты или изменения семьи:

- `GET /purchases/{id}` при `succeeded` возвращает `retry_after_seconds`.
- `POST /family/invites/{id}/accept` возвращает `config_retry_after_seconds`.

### 12.9 Аккаунт: способы входа, привязки, сессии

**`GET /account`**:

```json
{"user_id": 42,
 "methods": [{"type": "email", "value": "a@b.ru", "verified": true},
             {"type": "telegram", "value": 123456, "username": "ivan", "verified": true}],
 "email": "a@b.ru", "telegram": {"id": 123456, "username": "ivan"},
 "can_unlink_email": true, "can_unlink_telegram": true,
 "recovery": {"email": true, "telegram": true, "hint": "…"}}
```

**Вход через Telegram из приложения (Telegram Desktop, ПК, телефон без мини-приложения)**

1. `POST /auth/telegram/start` `{"device": "Windows · OEV"}` → `{"login_id", "poll_token", "bot_url", "tg_url", "expires_in": 300, "poll_interval_seconds": 2}`.
2. Откройте `tg_url` (`tg://resolve?…`, откроет установленный Telegram) или `bot_url` (`https://t.me/…`).
3. Бот покажет «Вход в приложение…» с кнопками «✅ Подтвердить» и «🚫 Это не я».
4. Каждые 2 секунды вызывайте `POST /auth/telegram/poll` `{"login_id", "poll_token"}`. Статус будет `pending`, `denied`, `expired`, `used` или `confirmed`.
5. При `confirmed` придёт `session_token`. Обменяйте его через `POST /auth/token` `{"session_token"}`, как при входе по почте. Билет одноразовый, живёт 10 минут.

`poll_token` знает только приложение. Без него чужой человек не сможет забрать вход, даже если увидит ссылку на бота.

**Привязать Telegram к аккаунту, созданному по почте**

1. `POST /account/telegram/link/start` (с токеном) → тот же ответ, что у `/auth/telegram/start`.
2. Человек подтверждает в боте.
3. Опрашивайте `POST /account/telegram/link/complete` `{"login_id", "poll_token"}`.

Статусы привязки:

| Статус | Что делать |
|---|---|
| `pending` | ждать подтверждения в боте |
| `confirmed` | готово, в ответе обновлённый `account` |
| `conflict` | этот Telegram уже у другого аккаунта. В `merge` придёт превью: что останется после объединения. Повторите запрос с `"merge": true`, чтобы объединить аккаунты |

**Привязать или сменить email**

1. `POST /account/email/send` `{"email"}` — отправить код.
2. `POST /account/email/verify` `{"email", "code", "merge": false}` — подтвердить.

Если email уже принадлежит другому аккаунту, придёт `409 merge_required` с превью. Повторите с `"merge": true`.

**Отвязать способ входа**

- `DELETE /account/email` — отвязать email.
- `DELETE /account/telegram` — отвязать Telegram.

Единственный способ входа отвязать нельзя: придёт `409 last_method`.

**Восстановление доступа**

- `POST /auth/recovery` `{"email"}` отправляет код на почту аккаунта.
- Ответ одинаковый, есть такой email или нет — так перебором не узнать чужие адреса.
- Дальше всё как при входе по почте: `POST /auth/email/verify`, затем `POST /auth/token`.
- Если почта не привязана, восстановить доступ можно через Telegram (`/auth/telegram/start`).

**Активные сессии**

- **`GET /auth/sessions`** → `{"items": [{"id", "current", "ip", "user_agent", "created_at", "last_used_at", "expires_at"}]}`.
- **`DELETE /auth/sessions/{id}`** — завершить сессию. Её refresh-токен перестаёт работать сразу, access-токен — после истечения (до 15 минут).
- **`POST /auth/sessions/revoke-others`** — завершить все сессии, кроме текущей.

---

## Для владельца сервера

1. API включено по умолчанию. Панель → проект → Настройки → «Приложение (API)»: включить/выключить, ключи приложения (`X-App-Key`) и «Требовать ключ», адрес возврата после оплаты (`{payment_id}` подставляется), шаблон ссылки-приглашения (`{code}`), обход белых списков в платной подписке.
2. Отдельный домен API (по желанию): A-запись `api.example.com` на сервер панели → `.env`: `API_DOMAIN=api.example.com` → `install.sh` → 1. На нём клиент шлёт `X-Project`.
3. ЮKassa: Интеграция → HTTP-уведомления → `https://<домен мини-приложения>/webhooks/payments/yookassa` (старый `/yookassa` тоже работает).
4. Проверка: `curl https://<домен>/api/v1/tariffs` возвращает список тарифов.
5. Браузерный клиент на другом домене: добавить домен в `CORS_ORIGINS` в `.env`.
6. Ссылки для приложения (`GET /app/config`):
   - чат поддержки — `SUPPORT_URL` в настройках проекта (ссылка `https://t.me/...`); иначе берётся бот проекта;
   - сайт поддержки, оферта и политика — от домена сайта или мини-приложения (`/support`, `/legal/offer`, `/legal/privacy`);
   - канал — «Канал» в настройках проекта.
7. Скорость тарифа (по желанию) — настройка `tariff_speed_mbps` (число, Мбит/с). Пусто — «без ограничения».
8. Подписи серверов (по желанию) — настройка `app_servers_meta`, JSON по id хоста: `{"<uuid хоста>": {"name": "Франкфурт", "city": "Франкфурт", "country": "Германия", "region": "europe", "tags": ["fast"], "hidden": false}}`. Без неё страна, флаг и город берутся из имени хоста (`🇩🇪 Германия · Франкфурт`) и кода страны ноды.
9. Вход через Telegram из приложения работает через бота проекта: отдельной настройки не нужно, бот должен быть запущен.

Устройство на сервере (очередь выдачи, леджер, схема БД) — `docs/API_V1.md`.
