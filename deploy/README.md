# Постоянное размещение UniBot

Конфигурация для одного Linux VPS с Docker Engine и плагином Docker Compose.
Бот, API и мини-приложение работают в контейнере Node.js 24; Caddy обслуживает
публичный HTTPS. Порт Node.js и база SQLite не публикуются на сервере.

## Подготовка сервера

1. Установите Docker Engine и Compose по официальной инструкции для ОС сервера:
   https://docs.docker.com/engine/install/ . Включите запуск Docker при загрузке ОС.
2. Направьте A-запись домена на публичный IPv4 сервера. AAAA добавляйте только
   при рабочем IPv6. Откройте входящие TCP 80 и 443; сохраните доступ по SSH.
3. Скопируйте в отдельный каталог на сервере `Dockerfile`, `.dockerignore`,
   `compose.yaml`, `package.json`, `package-lock.json`, `src/`, `web/`, `content/`,
   `scripts/` и `deploy/`. Создайте каталог `certs/`.
4. В корне проекта создайте файл конфигурации:

   ```sh
   cp deploy/production.env.example .env.production
   chmod 600 .env.production
   ```

   Заполните домен, токен и username бота через редактор на сервере.
   Не используйте демонстрационные значения. `.env.production` исключён из Git
   и образа Docker. Локальный Windows-файл `.env` для Compose не требуется.

## Проверка и запуск

Команды выполняются из корня проекта на сервере:

```sh
docker compose --env-file .env.production config --quiet
docker compose --env-file .env.production build --pull
docker compose --env-file .env.production run --rm --no-deps app node scripts/check-tls.js
```

TLS-проверка не отправляет токен. Если Linux не доверяет сертификату MAX,
получите CA bundle из официального источника, положите его в `certs/` и укажите
`MAX_CA_CERT_PATH=/app/certs/имя-файла.pem`. Повторите проверку; TLS не отключайте.

Перед запуском остановите прежний экземпляр бота на компьютере или другом сервере.
Для одного токена запускайте только один контейнер `app`.

```sh
docker compose --env-file .env.production up -d
docker compose --env-file .env.production ps
docker compose --env-file .env.production logs --tail=50 app caddy
```

Caddy получает и обновляет сертификат автоматически. Откройте
`https://ВАШ-ДОМЕН/app/` и `https://ВАШ-ДОМЕН/health` — второй адрес должен вернуть
200 после успешного обращения к MAX. В начале запуска возможен 503.
Укажите URL мини-приложения в настройках бота MAX, затем обновите меню `/menu`.
Проверьте открытие калькулятора, расчёт и восстановление баллов после закрытия.

`restart: unless-stopped` перезапускает контейнер после завершения процесса
и перезагрузки сервера, если Docker запускается автоматически. Метка `unhealthy`
сама по себе не перезапускает контейнер: она сигнализирует о проблеме связи
с MAX или обработки обновлений. Сетевые ошибки приложение повторяет самостоятельно.

## Сохранение существующей базы

При первом запуске без переноса создаётся пустая база. Чтобы сохранить пользователей
и их настройки, сначала остановите старый UniBot, затем скопируйте `unibot.sqlite`
и существующие `unibot.sqlite-wal`, `unibot.sqlite-shm` в закрытый каталог `migration/`
на сервере. Не копируйте работающую SQLite как обычный одиночный файл.

До запуска нового бота создайте контейнер и перенесите файлы:

```sh
docker compose --env-file .env.production create app
docker compose --env-file .env.production cp migration/. app:/app/data/
docker compose --env-file .env.production run --rm --no-deps --user root app chown -R node:node /app/data
```

После этого запускайте сервисы командой `up -d` выше.

## Резервная копия и обновление

База и сертификаты хранятся в именованных Docker volumes и переживают пересоздание
контейнеров. Это не заменяет резервную копию на отдельном носителе.
Для согласованной копии базы с короткой остановкой:

```sh
mkdir -p backups
chmod 700 backups
backup_dir="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir "$backup_dir"
docker compose --env-file .env.production stop app
docker compose --env-file .env.production cp app:/app/data/. "$backup_dir/"
docker compose --env-file .env.production start app
```

Проверьте результат копирования и храните копию вне VPS. Для восстановления
остановите `app`, сохраните текущую базу, затем перенесите полный набор файлов
из выбранной копии в пустой volume данных и восстановите владельца `node:node`.

После резервной копии загрузите обновлённые исходники и выполните:

```sh
docker compose --env-file .env.production build --pull
docker compose --env-file .env.production up -d
docker compose --env-file .env.production ps
```

Не используйте `docker compose down -v`: флаг `-v` удаляет базу и сертификаты.

Документация: [Caddy HTTPS](https://caddyserver.com/docs/automatic-https),
[подключение приложения MAX](https://dev.max.ru/docs/webapps/introduction).
