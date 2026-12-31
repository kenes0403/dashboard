# Деплой LifeOS на homelab-ноутбук (Ubuntu + Tailscale)

Адрес: **https://app.kenessary.com**, доступен с устройств в вашем tailnet и, по желанию, из домашней сети (см. [Доступ из LAN](#доступ-из-lan)).

Как это устроено:
- DNS-запись в Route53 указывает на Tailscale-IP ноутбука (100.x.y.z). Вне tailnet этот адрес никуда не ведёт.
- Caddy слушает только этот IP и, если задан `LAN_IP`, адрес ноутбука в домашней сети. В интернет порты не открыты.
- Сертификат Let's Encrypt Caddy получает через проверку DNS-01 в Route53, поэтому ноутбуку не нужен доступ из интернета.
- CI деплоит через Tailscale SSH (порт 22), SSH-ключи ему не нужны.
- Вы со своих устройств в tailnet входите обычным SSH по ключу на порт 2222, без авторизации в браузере.

```
браузер (в tailnet) ──https──▶ app.kenessary.com = 100.x.y.z ──▶ Caddy :443 ──▶ api / SPA
GitHub Actions (tag:ci) ──Tailscale SSH──▶ deploy@lifeos ──▶ deploy.sh <sha> (pull из GHCR)
Caddy ──DNS-01──▶ Route53 TXT _acme-challenge.app.kenessary.com ──▶ Let's Encrypt
```

| Файл | Где | Что делает |
|---|---|---|
| `../infra/dns/main.tf` | ваш Mac, Terraform | A-запись `app.kenessary.com` → Tailscale-IP; IAM-пользователь, который может менять только TXT `_acme-challenge.app` |
| `setup-homelab.sh` | ноутбук, один раз, `sudo` | Docker, Tailscale, пользователь `deploy`, привязка к Tailscale-IP при загрузке, без сна с закрытой крышкой, ротация логов, автообновления, таймер бэкапа |
| `make-env.sh` | ваш Mac | `deploy/.env.prod` со случайными паролями (в git не попадает) |
| `deploy.sh` | ноутбук (вызывает CI) | pull образов по тегу, рестарт, health-check |
| `backup.sh` / `restore.sh` | ноутбук | `pg_dump` каждую ночь в 03:30, 14 дней / восстановление |
| `../docker-compose.homelab.yml` + `../caddy/Caddyfile.homelab` | ноутбук | Caddy на Tailscale-IP (и `LAN_IP`), TLS через Route53 |

## 1. Политика Tailscale (admin console → Access controls)

```jsonc
{
  "tagOwners": {
    "tag:homelab": ["autogroup:admin"],
    "tag:ci":      ["autogroup:admin"]
  },
  "grants": [
    // вы со своих устройств: сайт (80 перенаправляет на 443) и SSH
    // 2222: OpenSSH по ключу; 22 не нужен, его на ноутбуке занимает Tailscale SSH для CI
    { "src": ["autogroup:member"], "dst": ["tag:homelab"], "ip": ["443", "80", "2222"] },
    // CI: только SSH до ноутбука
    { "src": ["tag:ci"], "dst": ["tag:homelab"], "ip": ["22"] }
  ],
  "ssh": [
    // только CI, без интерактива и только как deploy
    { "action": "accept", "src": ["tag:ci"], "dst": ["tag:homelab"], "users": ["deploy"] }
  ]
}
```

## 2. Ноутбук

```bash
scp deploy/setup-homelab.sh <user>@<ноутбук>:      # с Mac
sudo bash setup-homelab.sh                          # на ноутбуке
sudo tailscale up --ssh --advertise-tags=tag:homelab --hostname=lifeos
tailscale ip -4                                     # → 100.x.y.z, пригодится дальше
```

Вход со своего Mac по ключу (порт 2222):

```bash
ssh-copy-id -p 2222 <user>@lifeos       # один раз, пока есть доступ (или допишите .pub в ~/.ssh/authorized_keys)
```

`~/.ssh/config`:

```
Host lifeos
  Port 2222
  User <user>
  IdentityFile ~/.ssh/id_ed25519
```

Если ноутбук на Wi-Fi, лучше подключить его кабелем или хотя бы отключить энергосбережение Wi-Fi.

## 3. DNS и сертификат (Terraform, на Mac)

```bash
cd infra/dns
export AWS_PROFILE=personal
terraform init
terraform apply -var tailscale_ip=100.x.y.z
```

Создаётся 4 ресурса: A-запись и IAM-пользователь `lifeos-caddy-acme` с политикой и ключом доступа.
State лежит в `s3://kenessary-terraform/lifeos/dns/`. Корневой `kenessary.com` и остальные записи не трогаются.

Tailscale-IP ноутбука не меняется, пока узел не удалят из tailnet. Если удалят, повторите `apply` с новым IP.

## 4. Секреты

```bash
deploy/make-env.sh                                            # → deploy/.env.prod
terraform -chdir=infra/dns output -raw caddy_env >> deploy/.env.prod
# заполните ALLOWED_EMAIL, GOOGLE_CLIENT_ID/SECRET, ANTHROPIC_API_KEY
scp deploy/.env.prod deploy@lifeos:/opt/lifeos/.env
```

В Google Cloud Console → OAuth client добавьте redirect URI:
`https://app.kenessary.com/api/auth/callback` и `https://app.kenessary.com/api/google/callback`.

Без Google OAuth прод не стартует (`ENV=prod` это проверяет). Так задумано: иначе любой участник tailnet получил бы доступ.

## 5. GitHub Actions

1. Tailscale admin console → Settings → **Trust credentials / OAuth clients** → новый клиент со scope **Auth Keys (write)** и тегом `tag:ci`.
2. GitHub repo → Settings → Secrets and variables → Actions:
   - Secrets: `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`
   - Variables: `DEPLOY_HOST` = `lifeos` (MagicDNS-имя ноутбука)

После этого каждый push в `main` проходит тесты, собирает образы `linux/amd64` в GHCR, подключается к tailnet как эфемерный `tag:ci` и запускает на ноутбуке `deploy.sh <sha>`.

Первый деплой без CI (на ноутбуке, нужен GitHub-токен с `read:packages`):

```bash
echo <token> | docker login ghcr.io -u <github-user> --password-stdin
/opt/lifeos/deploy/deploy.sh latest
```

Первый запуск Caddy получает сертификат примерно за минуту. Ход видно в логах: `docker compose logs -f web`.

## Доступ из LAN

Чтобы открывать сайт с ПК в той же домашней сети без Tailscale.

1. **Постоянный адрес ноутбука.** В роутере закрепите за ноутбуком IP (DHCP reservation), например `192.168.1.50`. Узнать текущий: `ip -4 addr` на ноутбуке.
2. **Caddy слушает этот адрес.** В `/opt/lifeos/.env` на ноутбуке добавьте `LAN_IP=192.168.1.50`, затем `deploy/deploy.sh latest` (или дождитесь следующего деплоя). Проверка: `sudo ss -ltnp | grep -E ':(80|443) '` показывает и `100.x.y.z`, и `192.168.1.50`.
3. **Имя на ПК.** Адрес остаётся тем же, `https://app.kenessary.com`, иначе не сойдутся сертификат, OAuth redirect и cookie. Добавьте строку в hosts:
   - Windows: `C:\Windows\System32\drivers\etc\hosts` (Блокнот от администратора), затем `ipconfig /flushdns`
   - macOS / Linux: `/etc/hosts`

   ```
   192.168.1.50  app.kenessary.com
   ```
4. Откройте https://app.kenessary.com. Вход через Google тот же, что и через Tailscale.

Если на ПК тоже стоит Tailscale, строка в hosts имеет приоритет, и трафик пойдёт напрямую по LAN. Если на ноутбуке включён ufw, разрешите порты из домашней подсети: `sudo ufw allow from 192.168.1.0/24 to any port 80,443 proto tcp`.

Сайт становится доступен любому устройству в домашней сети, но без входа через ваш Google-аккаунт (`ALLOWED_EMAIL`) данные никто не увидит.

## Доступ для семьи

1. В приложении: аватар → **Family** → введите Google-email члена семьи → **Add**.
2. Google: если OAuth-приложение в Google Cloud Console в режиме **Testing**, добавьте этот email в **OAuth consent screen → Test users**, иначе Google не пустит его на вход (и к подключению Google Calendar).
3. Tailscale: в admin console → **Users** → **Invite users** пригласите его в tailnet; на его устройстве установите Tailscale и войдите. В политике выше правило `autogroup:member` даёт и SSH-порт 2222, поэтому лучше сузить: для себя оставьте `"src": ["you@example.com"]` с портами `443, 80, 2222`, а для члена семьи добавьте `{ "src": ["partner@example.com"], "dst": ["tag:homelab"], "ip": ["443", "80"] }`.
4. Он открывает `https://app.<домен>` и входит своим Google-аккаунтом. Finance общий, календари видны друг другу, остальное у каждого своё.
5. Один iPad на двоих: войдите по очереди обоими аккаунтами (аватар → **Add account**). Дальше переключение без Google: аватар → **Switch to …** или **Switch user** (экран выбора). Чтобы другой не открыл ваши разделы, поставьте PIN: аватар → **Family** → **Set PIN**.

## Claude connector (MCP)

API отдаёт MCP-сервер (Streamable HTTP) по адресу `https://app.kenessary.com/api/mcp`. Через него Claude читает и меняет проекты и задачи, быстрые to-do, отклики и карточки интервью. Сервер доступен там же, где и само приложение: в tailnet и в домашней сети.

1. В приложении: аватар → **Claude connector** → **New token**. Токен показывается один раз; в базе хранится только его SHA-256. Отозвать токен можно в том же окне. Если сменить `ALLOWED_EMAIL`, перестают работать все токены.
2. Claude Code:
   ```bash
   claude mcp add --transport http lifeos https://app.kenessary.com/api/mcp --header "Authorization: Bearer lifeos_…"
   ```
3. Claude Desktop: Settings → Developer → Edit config, затем добавить сервер через `npx -y mcp-remote <url> --header "Authorization: Bearer …"`. Готовый JSON показан в том же окне приложения.

Инструменты:
- проекты и задачи: `list_projects`, `get_board`, `create_project`, `add_task`, `update_task`, `move_task`, `complete_task`, `delete_task`, `today`;
- быстрые to-do: `list_todos`, `add_todo`, `set_todo_done`, `delete_todo`;
- отклики: `list_applications`, `add_application`, `update_application`;
- интервью: `list_interviews`, `get_interview`, `add_interview_round`;
- календарь: `my_availability` (свободное время и текст для рекрутера);
- напоминания на телефон: `list_reminders`, `add_reminder`, `delete_reminder`.

Подключить claude.ai или телефон можно будет на этапе 2: для этого нужны публичный адрес (Tailscale Funnel) и OAuth.

Каждый член семьи подключает своего Claude сам: под своим аккаунтом аватар → **Claude connector** → **New token**. Токен работает от его имени: свои разделы его, Finance и Shopping общие, `family_schedule` показывает календарь другого.

## Эксплуатация

На ноутбуке, в каталоге `/opt/lifeos`, с переменными `export COMPOSE_FILE=docker-compose.yml:docker-compose.homelab.yml TS_IP=$(tailscale ip -4)`:

| Задача | Команда |
|---|---|
| Статус | `docker compose ps` |
| Логи | `docker compose logs -f --tail 100 api worker web` |
| Бэкап сейчас | `sudo systemctl start lifeos-backup && journalctl -u lifeos-backup -n 5` |
| Восстановить | `deploy/restore.sh /var/backups/lifeos/<файл>.dump` |
| Откат версии | `deploy/deploy.sh <старый git sha>` |
| Ротация ключа ACME | `terraform -chdir=infra/dns apply -replace=aws_iam_access_key.acme`, обновить `.env`, `deploy.sh` |

**Бэкапы лежат на том же диске**, что и база. Время от времени копируйте `/var/backups/lifeos` на другой носитель или в облако.
