# LifeOS

Личный дашборд (метрики, привычки, канбан, Education, Finance: доходы, расходы и подписки в двух кошельках, $ и ₸), подбор вакансий (около 15 в день), ATS-резюме в Google Docs и трекер откликов.

- Архитектура, стек и хостинг: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- План, TODO и прогресс: [PLAN.md](PLAN.md)
- Деплой на homelab-ноутбук (`app.kenessary.com`, только через Tailscale): [deploy/README.md](deploy/README.md)

## Быстрый старт

```bash
cp .env.example .env   # по умолчанию DEV_AUTH_BYPASS=true: вход без Google
make up                # db → migrate → api + worker + web (Caddy)
open http://localhost
```

| Команда | Что делает |
|---|---|
| `make up` / `make down` | поднять или остановить всё |
| `make logs` | логи всех сервисов |
| `make test` | тесты backend (отдельная БД `<db>_test`) |
| `make lint` / `make fmt` | ruff + mypy, eslint + prettier + tsc |
| `make web-dev` | Vite с hot-reload на :5173 (проксирует `/api` в контейнер api) |
| `make gen-api` | обновить TS-типы API из OpenAPI |

API-документация: http://localhost/api/docs

Pre-commit: `pipx install pre-commit && pre-commit install` (до этого выполните `npm ci` в `frontend/`).

## Сервисы

| Сервис | Что делает |
|---|---|
| `db` | Postgres 16 + pgvector (данные, векторы, очередь задач) |
| `migrate` | одноразовый: `alembic upgrade head`, после него стартуют api и worker |
| `api` | FastAPI: auth + модули dashboard / applications / interviews / education / finance / calendar / push / mcp |
| `worker` | Procrastinate: фоновые и cron-задачи (сбор вакансий, скоринг, резюме, push, курс USD/KZT) |
| `web` | Caddy: статика SPA, `/api` → api, автоматический HTTPS в проде |

## Google: вход и Google Drive

Один OAuth client на оба сценария.

1. [Google Cloud Console](https://console.cloud.google.com/): создайте проект и включите **Google Drive API** (APIs & Services → Library).
2. OAuth consent screen: тип External, добавьте scope `.../auth/drive.file` (он не «чувствительный», проверка Google не нужна). Затем **Publish app**: в режиме Testing refresh-токены живут 7 дней.
3. Credentials → OAuth client ID (Web application), Authorized redirect URIs:
   - `http://localhost/api/auth/callback` и `http://localhost/api/google/callback`
   - `https://app.<домен>/api/auth/callback` и `https://app.<домен>/api/google/callback`
4. В `.env` укажите `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAIL`, выполните `make up`.
5. Вход: поставьте `DEV_AUTH_BYPASS=false`. Drive: «Резюме» → «Подключить Google Drive».

Приложение видит только созданные им файлы (папка «LifeOS Resumes»). Refresh-токен хранится зашифрованным (ключ выводится из `SECRET_KEY`: если его сменить, Google нужно будет подключить заново).

## Claude

`ANTHROPIC_API_KEY` в `.env`, модель задаётся через `LLM_MODEL_RESUME` (по умолчанию `claude-opus-5-5`). После изменения выполните `docker compose up -d api worker`.
