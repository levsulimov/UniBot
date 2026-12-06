# Обновление вопросов и подключение OpenRouter

Архив `.tools/unibot-ai-update.tar.gz` подготовлен для существующей установки в `/opt/unibot`.
Он не содержит `.env`, `.env.production`, ключей, сертификатов и базы данных.
Сначала отзовите ключ, попавший в переписку, и создайте новый в OpenRouter.

На компьютере в PowerShell (подставьте адрес сервера):

```powershell
& "C:\Program Files\Git\usr\bin\scp.exe" "C:\Users\lsuli\IdeaProjects\UniBot\.tools\unibot-ai-update.tar.gz" root@IP_СЕРВЕРА:/opt/unibot/
```

В консоли Timeweb сделайте резервную копию кода и SQLite. При любой ошибке не переходите к следующему шагу.

```sh
cd /opt/unibot
backup_dir="backups/before-ai-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
tar -czf "$backup_dir/code.tar.gz" src web content scripts compose.yaml Dockerfile .dockerignore
docker compose --env-file .env.production stop app
docker compose --env-file .env.production cp app:/app/data/. "$backup_dir/"
docker compose --env-file .env.production start app
```

Если копирование базы завершилось ошибкой, снова запустите прежний `app` и устраните причину до обновления.
После успешной копии распакуйте архив и откройте настройки:

```sh
tar -xzf unibot-ai-update.tar.gz
nano .env.production
```

Добавьте строки, подставив **новый** ключ непосредственно в редакторе:

```dotenv
OPENROUTER_API_KEY=НОВЫЙ_КЛЮЧ
OPENROUTER_MODEL=openrouter/free
```

Не меняйте остальные настройки. Сохраните Ctrl+O, Enter; выйдите Ctrl+X.
Не присылайте скриншоты строки с ключом. Без ключа останется поиск с выдержками.

```sh
docker compose --env-file .env.production build app
```

Только после успешной сборки:

```sh
docker compose --env-file .env.production up -d app
docker compose --env-file .env.production ps
docker compose --env-file .env.production exec app node scripts/check-ai.js
```

Ожидаемый итог проверки: `AI OK: generated answer with source references`.
Если показан fallback, проверьте актуальность ключа, квоту и доступность OpenRouter с сервера.
Бот при этом продолжит отвечать найденными выдержками. Первая загрузка новой версии автоматически добавит столбец ответа в таблицу вопросов.

В MAX: `/menu` → «Задать вопрос» → «Где заказать справку?».
Проверьте источники, следующий вопрос и возврат в меню у обеих ролей.

Документация API: https://openrouter.ai/docs/api_reference/overview
Бесплатный маршрутизатор: https://openrouter.ai/openrouter/free
