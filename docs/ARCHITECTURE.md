# LifeOS: архитектура

Личная платформа из четырёх модулей:

1. **Dashboard**: личные метрики, привычки, канбан задач.
2. **Job Radar**: сбор вакансий с разных площадок, фильтрация и ранжирование, около 15 лучших в день.
3. **Resume Forge**: ATS-резюме под конкретную вакансию с сохранением в Google Docs (и PDF в Drive).
4. **Application Tracker**: отдельная канбан-доска откликов (Saved → Applied → Screening → Interview → Offer / Rejected).

---

## 1. Нужны ли микросервисы?

**Нет. Лучше модульный монолит и отдельные worker-процессы.** Пользователь один, нагрузка близка к нулю. Настоящие микросервисы (отдельные БД, брокер, service discovery) удвоят время разработки и стоимость хостинга и ничего не дадут взамен.

При этом границы проведены так, чтобы любой модуль можно было вынести отдельно:

- код разбит на `modules/{dashboard,jobs,resumes,applications}`, у каждого свои router, models, services;
- модули общаются через сервисный слой и таблицу задач, а не через чужие таблицы напрямую;
- **деплоится как несколько контейнеров из одного образа**: `api` и `worker` (периодические задачи по cron Procrastinate выполняет в том же worker, так что «scheduler» на схеме — логическая роль, а не отдельный контейнер). Тяжёлые задачи (скрапинг, LLM, Google API) никогда не блокируют UI.

```
                 ┌───────────── Route53: app.<домен> ─────────────┐
                 ▼                                                 │
          ┌─────────────┐   /api/*   ┌──────────────┐              │
 browser ─▶   Caddy     ├───────────▶│  api (FastAPI)│             │
          │ TLS + static│            └──────┬───────┘              │
          └─────────────┘                   │ SQL + enqueue        │
             ▲ SPA (React)                  ▼                      │
                                   ┌──────────────────┐            │
                                   │ Postgres 16      │            │
                                   │ + pgvector       │◀──┐        │
                                   │ + очередь задач  │   │        │
                                   └──────────────────┘   │        │
                                            ▲             │        │
                         ┌──────────────────┴───┐  ┌──────┴──────┐ │
                         │ worker                │  │ scheduler   │ │
                         │ • scrape/ingest jobs  │  │ cron:       │ │
                         │ • embed + score       │  │ 06:00 fetch │ │
                         │ • tailor resume (LLM) │  │ 07:00 digest│ │
                         │ • Google Docs/Drive   │  │ 03:00 backup│ │
                         └───────────┬───────────┘  └─────────────┘ │
                                     ▼                              │
              Площадки вакансий · Claude API · Google Docs/Drive API · S3 (бэкапы)
```

## 2. Стек

| Слой | Выбор | Почему |
|---|---|---|
| Backend API | **Python 3.12 + FastAPI**, SQLAlchemy 2 (async), Alembic, Pydantic v2 | Скрапинг, LLM SDK, Google API и embeddings лучше всего поддерживаются в Python. Один язык на весь backend |
| Очередь / cron | **Procrastinate** (очередь на Postgres + periodic tasks) | Не нужен Redis, на один контейнер меньше. Ретраи, cron и блокировки есть. Запасной вариант: arq + Redis |
| БД | **PostgreSQL 16 + pgvector** | Реляционные данные (задачи, отклики) и векторный поиск «резюме ↔ вакансия» в одной БД |
| Embeddings | **fastembed** (локально, `multilingual-e5-small` или аналог) | Бесплатно, работает на CPU, понимает RU и EN |
| LLM | **Claude API** (`anthropic` SDK), модели задаются через env | Скоринг вакансий и переписывание резюме. Стоимость в §5 |
| Скрапинг | `httpx` для официальных API/RSS, **python-jobspy** для агрегаторов, Playwright только при крайней необходимости | API надёжнее и легальнее, чем headless-браузер |
| Google | `google-api-python-client` + OAuth (scope `drive.file`, `documents`) | Документы создаются в **вашем** Drive, а не у service account |
| Frontend | **React + Vite + TypeScript**, TanStack Query/Router, **shadcn/ui** + Tailwind, **dnd-kit** для канбана, **Recharts** для метрик | Лёгкий SPA, отдаётся статикой из Caddy, SSR не нужен |
| Auth | Google OAuth с allowlist на один email, сессия в httpOnly cookie | Этот же OAuth даёт доступ к Docs. Без отдельных паролей |
| Reverse proxy | **Caddy** | Автоматический HTTPS (Let's Encrypt), конфиг в 10 строк |
| Контейнеры | **Docker + Docker Compose**, multi-stage builds, образы для `linux/arm64` | Один `docker compose up` локально и на сервере |
| CI/CD | GitHub Actions: lint, test, build, push в GHCR, ssh deploy | Бесплатно для личного репозитория |
| Наблюдаемость | Логи в stdout (`docker compose logs`), Uptime Kuma или healthchecks.io для cron | Без тяжёлого Prometheus/Grafana на старте |

## 3. Модули и данные

### Dashboard
- `metrics(id, name, unit, target, kind[number|bool|duration])` и `metric_entries(metric_id, date, value)`: вес, сон, шаги, часы фокуса.
- `habits(id, name, days_of_week[1..7], color)` и `habit_checks(habit_id, date)`: streak по запланированным дням и годовой heatmap как в GitHub.
- Рейтинг привычек (`GET /dashboard/habits/progress`, считается из отметок, без своих таблиц): каждый день с привычками по расписанию — матч. Все привычки дня сделаны — победа, +25 Elo и бонус за серию побед (+2 за каждую, до +10); иначе поражение, минус пропорционально пропущенному, до −25. Сегодняшний день засчитывается, когда выигран, а проигрышем становится только после его окончания. Сезон начинается 2026-12-28 с 800 Elo, минимум 100. Уровни 1–10 по Elo: 0, 500, 700, 850, 1000, 1150, 1300, 1500, 1750, 2000. Медали с уровнями бронза / серебро / золото / бриллиант: Streaker (стрик), Win streak, Veteran (выигранные дни), Grinder (отметки), Climber (лучший уровень).
- На странице Habits нет метрик и фокус-таймера: метрики остались на главной странице и по-прежнему могут отмечать привычки.
- `boards / columns / tasks(id, column_id, title, description, priority, due, labels[], position)`: канбан на drag-n-drop.
- Главная страница: задачи на сегодня, привычки дня, графики метрик за 30 дней, виджет «вакансии дня» и воронка откликов.

### Job Radar
**Источники** (подключаются как плагины `sources/<name>.py` с общим интерфейсом `fetch() -> list[RawJob]`):

| Источник | Способ | Примечание |
|---|---|---|
| LinkedIn, Indeed, Glassdoor, Google Jobs | python-jobspy | не официально, используем бережно (раз в сутки, малые лимиты); LinkedIn может блокировать |
| Greenhouse / Lever / Ashby | публичные JSON job-board API | список целевых компаний, очень чистые данные |
| RemoteOK, Remotive, We Work Remotely | API / RSS | remote-вакансии |
| Djinni, Telegram-каналы | RSS / Telegram Bot API (позже) | опционально |

**Пайплайн (каждый день в 11:00 UTC ≈ 6:00 по Остину; код в `backend/app/modules/jobs/`):**
1. `fetch` из всех источников, затем нормализация в `jobs(id, source, external_id, url, title, company, location, remote, salary_min/max, currency, description, posted_at, hash)`.
2. **Дедупликация** по `hash(company + normalized_title + location)` и по URL.
3. **Жёсткие фильтры** из `search_profiles`: ключевые слова, стоп-слова, локация/remote, минимальная зарплата, seniority, возраст вакансии ≤ 7 дней, компании из blacklist.
4. **Embedding-скор**: косинусная близость вакансии к мастер-резюме (pgvector). Дальше идут топ-50.
5. **LLM-скор** (структурированный JSON-ответ): `fit_score 0–100`, `must_have_missing[]`, `why`, `red_flags[]`.
6. **Дайджест**: топ-15 по `0.3·embed + 0.7·llm` за вычетом уже просмотренных. Попадают в UI («Вакансии дня») и опционально в Telegram или email.
7. Действия по вакансии: «Сгенерировать резюме», «В трекер», «Скрыть». Скрытия учитываются в фильтрах.

### Resume Forge
- **Мастер-резюме** хранится один раз в структурированном виде (JSON Resume schema, расширенный): все проекты, достижения с метриками, навыки. Это единственный источник правды.
- Генерация под вакансию:
  1. извлечь из вакансии ключевые слова и требования;
  2. LLM **выбирает и переформулирует только существующие факты** (без выдумок; в промпте жёсткое правило и проверка «каждый буллет ссылается на id факта из мастера»);
  3. валидатор ATS: один столбец, стандартные заголовки (Experience, Education, Skills), без таблиц и картинок, покрытие ключевых слов ≥ 70 %, длина 1–2 страницы;
  4. **Google Docs**: копия doc-шаблона, заполнение через `documents.batchUpdate`, перемещение в папку `Resumes/<Company> – <Role> – <date>`; экспорт в PDF рядом;
  5. ссылка на doc сохраняется в `resumes(id, job_id, doc_id, pdf_id, keywords_coverage, created_at)`.
- Опционально: cover letter тем же пайплайном.

### Finance
Доллары и тенге — два отдельных кошелька: каждая запись принадлежит валюте, в которой её заплатили или получили, и сводка считается по одной валюте без пересчёта.
- `expenses(id, kind[expense|income], title, amount, currency[USD|KZT], rate, category, spent_on, notes, subscription_id)`: расходы и доходы. `rate` (тенге за 1 $ на тот день) хранится справочно.
- `subscriptions(id, name, amount, currency, category, period[weekly|monthly|yearly], next_due, active, url)`: подписки, аренда и другие регулярные платежи. «Paid» (`POST /finance/subscriptions/{id}/pay`) создаёт расход и сдвигает дату на период (31 января + месяц = 28/29 февраля).
- `fx_rates(day, usd_kzt, source)`: курс для конвертера. Порядок: сохранённый (ручной всегда главнее) → RSS Нацбанка РК → open.er-api.com → последний известный → 500. Повтор не чаще раза в 15 минут; worker обновляет каждые 3 часа (`finance.rate`).
- `GET /finance/summary?month=&currency=`: один кошелёк за месяц — доходы, расходы, остаток, сравнение с прошлым месяцем, по категориям (расходы и доходы отдельно), 6 месяцев, регулярные платежи в этой валюте и платежи на 14 дней.

### Семья (household)
- Владелец: аккаунт `ALLOWED_EMAIL`. В меню аккаунта → **Family** он добавляет email члена семьи (`household_members(id, owner_id, email)`); тот входит своим Google-аккаунтом и получает отдельного пользователя со своими данными. Проверка доступа (`is_allowed` в `auth/deps.py`) идёт на каждом запросе, при входе и для MCP-токенов: удалённый участник сразу теряет доступ, его данные остаются.
- **Finance общий**: зависимость `shared_user` подставляет владельца, так что все записи и подписки лежат под его `user_id`; `expenses.added_by_id` хранит, кто добавил запись (показывается, когда в семье больше одного человека).
- **Календарь**: `GET /calendar/partners` отдаёт события остальных членов семьи только для чтения; в Calendar они показаны пунктиром с именем, переключатель в меню календарей.
- Всё остальное (привычки, проекты, Education, Applications, Interviews, уведомления, токены MCP) у каждого своё.
- API: `GET /household`, `POST /household/members` (только владелец), `DELETE /household/members/{email}`. Миграция 0036.
- **Один iPad на двоих**: подписанная cookie-сессия хранит `uid` и список `accounts`, вошедших на этом устройстве (до 5). `GET /auth/accounts` (работает и без входа: экран входа показывает «Who's using LifeOS?»), `POST /auth/switch` (переключиться без повторного входа в Google), `POST /auth/lock` (Switch user: к выбору аккаунта, никого не забывая), `POST /auth/logout` (убрать только текущий аккаунт с устройства). Необязательный PIN на аккаунт (`users.pin_hash`, scrypt с солью; `PUT /auth/pin`): спрашивается при переключении на него; после 5 неверных попыток пауза 5 минут. Google-вход всегда с выбором аккаунта (`prompt=select_account`). Миграция 0037.

### Shopping (общий)
- `shopping_stores(id, user_id, name, color, position)`: магазины; при первом открытии создаются Costco, H-E-B, Target. `shopping_items(id, user_id, store_id, name, qty, note, done, done_at, added_by_id)`. Всё под `user_id` владельца (зависимость `shared_user`), `added_by_id` показывает, кто добавил.
- Купленное остаётся в «Bought» с кнопкой «Again», пока не нажать Clear. Добавление уже имеющегося названия возвращает старую запись, без дублей. Удаление магазина переносит его позиции в «Anywhere».
- API `/shopping`: список, `POST/PATCH/DELETE items`, `POST clear`, `POST/PATCH/DELETE stores`. MCP: `shopping_list`, `add_shopping_items`, `update_shopping_item`, `remove_shopping_item`, `clear_bought_items`, `add_shopping_store`, а для семьи `family` и `family_schedule`. Миграция 0038.

### Разделы в меню
- `users.hidden_sections` (JSON): разделы, которые человек скрыл у себя (аватар → **Sections**); у других меню не меняется, данные не удаляются. Today всегда на месте, его карточки скрытых разделов тоже не показываются. `PUT /auth/sections`. Общие разделы помечены значком людей.

### Сертификаты (Education → Certifications)
- `cert_paths(id, name, description, color, position)`: роадмап из экзаменов по порядку (Kubestronaut, AWS, свои).
- `certifications(id, path_id, name, code, issuer, color, image_url, status[planned|preparing|passed], position, target_date, passed_on, expires_on, valid_months, credential_id, credential_url, notes)`. Состояние считается по датам: active, expiring (≤ 90 дней), expired. Если указан срок действия и не указана дата окончания, она считается от даты сдачи.
- `cert_steps(id, cert_id, title, kind[course|mock|simulator|practice|lab|book|exam|other], url, done, done_on, position)`: шаги подготовки; первый отмеченный шаг переводит экзамен в preparing.
- API `/education/certs`: доска (роадмапы, все сертификаты с шагами, счётчики), CRUD сертификатов, шагов и роадмапов, порядок экзаменов и шагов, шаблоны `kubestronaut`, `aws`, `terraform` (экзамены по порядку со сроком действия и шагами; уже имеющиеся экзамены с тем же кодом просто входят в роадмап).
- MCP: `list_certifications`, `add_certification`, `update_certification`, `delete_certification`, `add_cert_step`, `set_cert_step_done`, `delete_cert_step`, `start_roadmap` (шаблон или своё название), `order_roadmap`. Роадмап можно указать по названию.

### Спринты
- `sprints(id, number, starts_on, ends_on, goal, closed_at, done_count, carried_count)`: двухнедельные спринты по всем проектам, один за другим. Первый начинается с понедельника; начало текущего спринта можно сдвинуть в настройках (спринт должен включать сегодня), конец и следующий спринт сдвигаются следом, и следующие начинаются в тот же день недели.
- `sprint_prefs(user_id, planning_weekday)`: день планирования (по умолчанию воскресенье). В этот день `current` создаёт следующий спринт и показывает баннер «Planning day»; задачи можно заранее положить в следующий спринт. Создаются по запросу (`current_sprint` в `dashboard/sprints.py`); если приложение долго не открывали, пустые периоды пропускаются, ритм сохраняется.
- `tasks.sprint_id`: задача в спринте. Остальные открытые задачи — бэклог. Когда спринт заканчивается, его статистика замораживается (сделано / перенесено), а незакрытые задачи переходят в следующий; сделанные остаются в истории своего спринта.
- API `/dashboard/sprints`: `current` (задачи с дорожками todo/doing/done по названию колонки и burndown), `backlog`, список-история, `PATCH` (цель, `starts_on`), `GET/PUT prefs`, `PUT /tasks/{id}` (`target`: current / next / backlog), `POST /tasks` (новая задача в «To do» проекта сразу в спринт), `POST /tasks/{id}/start` (в колонку «In progress»). MCP: `current_sprint`, `plan_task`, `set_sprint_goal`.
- На странице Projects две вкладки: Sprint (по умолчанию) и Projects; на карточках досок значок «Sprint», в окне задачи переключатель.

### Обновление фронтенда
- Каждая сборка Vite получает id (`__BUILD_ID__`) и кладёт его в `version.json`. `src/lib/update.ts` проверяет файл при возвращении в приложение и каждые 5 минут: при новой версии перезагружает страницу или, если ты что-то вводишь или открыт диалог, показывает тост «Reload». Нужно для приложения на экране «Домой» (iPad, телефон), которое неделями не перезагружается само.
- Caddy: `/assets/*` с `immutable` на год, всё остальное с `no-cache`.

### Interview prep
- Банк вопросов лежит markdown-файлами в `backend/app/modules/prep/qa/<раздел>/<NN-тема>.md`. Разделы: DevOps & Cloud, SRE & Reliability, System design, Coding & scripting, Behavioral, Recruiter/HM & offer (список и порядок в `bank.py`). У вопроса: уровень (junior/mid/senior), краткий ответ «Say this first», подробности, уточняющие вопросы с ответами и типичные ошибки. Формат описан в `bank.py`.
- `prep_progress(user_id, question_id, status[known|review|null], notes)`: отметка и свои заметки (для Behavioral это собственная STAR-история). `PUT /prep/progress`, `PUT /prep/notes`; строка удаляется, когда нет ни отметки, ни заметок.
- На странице: вкладки разделов с прогрессом, темы, поиск, фильтр и режим Practice (карточки: сначала «Review», потом неотмеченные).

### Application Tracker
- `applications(id, job_id, resume_id, status, applied_at, next_action, next_action_at, contact, notes, salary_expectation)` и `application_events(application_id, from_status, to_status, at, note)`.
- Канбан: **Saved → Applied → Screening → Interview → Offer → Rejected / Ghosted** (автоматически в Ghosted через 21 день без движения).
- Метрики воронки: отклики в неделю, конверсия по этапам, по источникам, по версии резюме. Видны на главном Dashboard.

## 4. Хостинг: VM vs Serverless vs ECS

> **Обновление 2026-11-11:** выбран homelab-ноутбук (Ubuntu) по адресу `app.kenessary.com`, доступный только через Tailscale (A-запись на Tailscale-IP, TLS через Route53 DNS-01), см. [deploy/README.md](../deploy/README.md). Сравнение ниже оставлено как обоснование и на случай переезда в облако.

Нагрузка: 1 пользователь, несколько фоновых задач в сутки, Postgres, иногда headless-браузер.

| Вариант | Примерная цена/мес | Плюсы | Минусы |
|---|---|---|---|
| **Lightsail 2 GB (рекомендую)** | **~$12** (IPv4, 60 GB SSD, трафик включены) | Docker Compose как локально, предсказуемая цена, снапшоты в один клик, Route53 работает напрямую | Сервер администрируете вы (обновления, бэкапы) |
| EC2 t4g.small + 30 GB gp3 | ~$12 + $2.4 + $3.6 (публичный IPv4) ≈ $18 | Полноценный EC2: SG, IAM role для S3, Savings Plan | Дороже Lightsail при тех же ресурсах |
| ECS Fargate + ALB + RDS | ~$70–100 (4 таска по ~$9, ALB ~$18, RDS t4g.micro ~$13, плюс NAT или IPv4) | Managed, автохилинг, «как в проде» | В 6–8 раз дороже без пользы для одного человека. ALB и NAT стоят денег даже без трафика |
| Lambda + API GW + DynamoDB / Aurora Serverless v2 | ~$3–15 | Почти бесплатно в простое | Playwright и скрапинг в Lambda неудобны, cold starts, сильный vendor lock-in, Docker почти не используется, разработка сложнее |

**Рекомендация: Lightsail 2 GB ($12)**, при нехватке памяти под Playwright переход на 4 GB ($24). Регион выбирайте ближе к себе, например `eu-central-1`.

- Route53: `A app.<домен>` указывает на static IP Lightsail; TLS выпускает Caddy.
- Бэкапы: ночной `pg_dump` в S3 (lifecycle 30 дней) и еженедельный автоснапшот Lightsail.
- Секреты в `.env` на сервере (`chmod 600`). Позже можно перейти на SSM Parameter Store.
- **Путь роста:** образы уже в GHCR, и при необходимости тот же compose переносится в ECS (task definition на каждый сервис) без переписывания кода.

## 5. Стоимость LLM (Claude API, цены на 2026-11)

Цены за 1M токенов: Opus 5.5 $4 / $20, Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50 (input / output).

Допущения: LLM-скор только для топ-50 вакансий после embedding-фильтра (~2k токенов входа и ~300 выхода на вакансию), 15 резюме в день (~6k входа и ~4k выхода на резюме).

| Задача | Opus 5.5 | Sonnet 5.5 | Haiku 5.5 |
|---|---|---|---|
| Скоринг 50 вакансий/день | ~$21/мес (~$10 через Batch API) | ~$10/мес | ~$0.5/мес |
| 15 резюме/день | ~$47/мес | ~$23/мес | ~$1.2/мес |

Модели задаются переменными `LLM_MODEL_SCORING` и `LLM_MODEL_RESUME`. **Выбор модели за вами** (см. открытые решения в PLAN.md). Разумно сравнить качество резюме на 5–10 реальных вакансиях до того, как фиксировать модель. Prompt caching мастер-резюме и системного промпта дополнительно снижает стоимость входа.

**Итого: ~$12 (сервер) + $0.5 (Route53) + LLM по выбранной модели.**

## 6. Безопасность и юридические моменты

- Приложение закрыто Google OAuth (allowlist из одного email). Можно добавить Caddy IP allowlist.
- Refresh token Google хранится в БД в зашифрованном виде (Fernet, ключ в env).
- Скрапинг LinkedIn и Glassdoor нарушает их ToS. Используйте низкие лимиты на свой страх и риск, а для надёжной работы опирайтесь на официальные API (hh, Greenhouse, Lever, Ashby, RemoteOK).
- **Автоматической подачи откликов нет**: только подбор и подготовка. Решение об отклике остаётся за вами (это и безопаснее для аккаунтов на площадках).
