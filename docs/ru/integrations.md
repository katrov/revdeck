# Интеграция с харнессами

[English](../integrations.md) | Русский

У revdeck три переносимых слоя и один адаптерный:

- **MCP** (stdio) — инструменты `revdeck_*` работают в любом клиенте с MCP; `revdeck_skill` отдаёт
  документы процедур из установленного пакета.
- **CLI** — те же возможности без MCP: `revdeck review/feedback/open/context/findings/reply/publish`.
- **`/`-команда** — у каждого харнесса своя; revdeck больше её не устанавливает — используйте MCP
  prompts или плагин-обёртку, где харнесс это даёт, а в остальных случаях — MCP-инструменты.

Достаточно одного MCP: подключите сервер один раз на уровне пользователя или харнесса, и агент
читает процедуры через `revdeck_skill`; файлы в проекте не нужны. Инструкции сервера указывают на
этот инструмент. `revdeck init` пишет только `.revdeck.yml`, строки в `.gitignore` и — для Claude и
Cursor — проектную запись MCP; файлы скилла и команд он не копирует. Без MCP остаётся CLI: агент
вызывает команды через shell.

## Матрица

`init` всегда пишет `.revdeck.yml` и строки в `.gitignore`; в таблице — проектный MCP-конфиг, который
он добавляет. Скилл и процедуры для любого харнесса приходят из пакета через MCP (`revdeck_skill`).

| Харнесс | Проектный MCP-конфиг из `init` | Примечания |
|---|---|---|
| Claude Code | `.mcp.json` | `/revdeck` требует обёртки или MCP prompt |
| Cursor | `.cursor/mcp.json` | `/revdeck` требует обёртки или MCP prompt |
| Codex CLI | — | MCP в `~/.codex/config.toml` (вручную) |
| Gemini CLI | — | MCP в настройках Gemini (вручную) |
| OpenCode | — | подключите MCP в харнессе |
| GitHub Copilot | — | подключите MCP в харнессе |
| DSH | — | печатает YAML-сниппет для профиля Cordis; MCP prompts не поддерживаются |
| Универсальный | — | подключите любой MCP-клиент |

`revdeck init --adapters claude,cursor` включает нужные явно; остальные только печатают подсказку
(DSH) или ничего не делают. Повторный `init` лишь мержит запись `revdeck` в MCP и не трогает чужие
ключи.

## Явные команды сценариев

Команда харнесса вроде `/revdeck` принимает режим первым аргументом (если её даёт обёртка или MCP
prompt); `revdeck init` файлы команд больше не устанавливает:

| Вызов | Сценарий |
|---|---|
| `/revdeck review 442` | чужой MR: процедура `Review.md` |
| `/revdeck feedback 442` | свой MR: процедура `Feedback.md` |
| `/revdeck open 442` | нейтральная загрузка; контекст отметит, ваш ли это MR |

Те же глаголы есть в CLI (`revdeck review 442`, `revdeck feedback 442`) и в MCP —
`revdeck_context` с `scenario=review|feedback`. `revdeck open` печатает подходящую следующую команду,
если пользователь платформы и автор MR известны. Сценарий не сохраняется: это аргумент вызова, а не
свойство ревью. Без команды харнесса вызовите `revdeck_skill` и MCP-инструменты напрямую.

Скилл поставляется внутри пакета: `skills/revdeck/<locale>/` (`SKILL.md`, `Review.md`, `Feedback.md`,
`Feature.md`, `Criteria.md`, `Rules.md`, `Sources.md`, `LanguageRules.md`). MCP-клиенты читают его
через `revdeck_skill`; `init` в репозиторий его не копирует. Старые версии устанавливали
`.agents/skills/revdeck`, `.claude/skills/revdeck` и файлы команд; `revdeck eject` их удаляет.

Вложения комментариев загружает демон на хосте. GitLab использует project uploads и возвращает
абсолютный URL; у GitHub публичного API загрузки нет, поэтому редактор просит вставить ссылку.

## MCP

```json
{
  "mcpServers": {
    "revdeck": {
      "command": "npx",
      "args": ["-y", "revdeck", "mcp"],
      "env": { "REVDECK_LANG": "en" }
    }
  }
}
```

`init` пишет `npx -y revdeck mcp` в проектный MCP-конфиг; подключение на уровне пользователя файлов
в проекте не требует. Инструкции сервера говорят агенту вызвать `revdeck_skill`, который читает
`SKILL.md` и остальные документы процедур из установленного пакета, — они следуют за версией revdeck
без повторного `init`. Публикация через MCP
требует `approval_id`: его выдаёт человек в UI или CLI с `--yes`, агент получить не может.

## Разрешения на MCP-инструменты

По умолчанию клиент спрашивает подтверждение перед каждым вызовом MCP-инструмента. Инструменты
revdeck в основном только читают; черновики и публикация не обходят защиту: для `revdeck_publish`
всё равно нужен `approval_id`, который выдаёт человек, поэтому разрешение инструментов не отменяет
подтверждение публикации.

Для Claude Code добавьте инструменты в `.claude/settings.local.json` (личные настройки) или
`.claude/settings.json` (общие для репозитория):

```json
{
  "permissions": {
    "allow": [
      "mcp__revdeck__revdeck_skill",
      "mcp__revdeck__revdeck_list",
      "mcp__revdeck__revdeck_status",
      "mcp__revdeck__revdeck_open",
      "mcp__revdeck__revdeck_context",
      "mcp__revdeck__revdeck_threads",
      "mcp__revdeck__revdeck_diff",
      "mcp__revdeck__revdeck_rules",
      "mcp__revdeck__revdeck_checks",
      "mcp__revdeck__revdeck_notes",
      "mcp__revdeck__revdeck_feature",
      "mcp__revdeck__revdeck_feature_note",
      "mcp__revdeck__revdeck_set_summary",
      "mcp__revdeck__revdeck_draft_findings",
      "mcp__revdeck__revdeck_draft_reply",
      "mcp__revdeck__revdeck_publish_preview",
      "mcp__revdeck__revdeck_publish"
    ]
  }
}
```

Свежий Claude Code понимает и glob `mcp__revdeck__*`, но явный список работает в большем числе
версий. Если используете CLI вместо MCP, разрешите ещё `Bash(revdeck:*)`.

Для Cursor создайте `.cursor/permissions.json` (или `~/.cursor/permissions.json`):

```json
{
  "mcpAllowlist": ["revdeck:*"]
}
```

Если нужно разрешить только отдельные инструменты, используйте записи вида
`revdeck:revdeck_context`. После изменения файла перезапустите или перезагрузите редактор/агента.

## DSH

MCP-клиент DSH подключается в профиле Cordis:

```yaml
- id: mcp-revdeck
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: revdeck
    transport: stdio
    command: npx
    args: ['-y', 'revdeck', 'mcp']
    env:
      REVDECK_LANG: en
```

Инструменты появятся как `mcp__revdeck__*`; инструкции сервера тоже попадают в системный промпт.
MCP prompt templates DSH не поддерживает, поэтому `/revdeck` требует host-команды
(`ctx.commands.register`) или client action — это отдельный плагин-обёртка. До него используйте
`revdeck_skill` для загрузки процедуры и MCP-инструменты: `/`-слэш не обязателен для работы, а файлы
скилла в проекте устанавливать не нужно.

## Контейнер и devcontainer

Демон, `glab` и `gh` остаются на хосте; контейнеру нужен только CLI или MCP-сервер revdeck.
Настройки devcontainer генерируются из корня репозитория:

```bash
revdeck devcontainer          # показать mounts и окружение
revdeck devcontainer --write  # добавить их в .devcontainer/devcontainer.json
```

`--write` монтирует стабильный мост `~/.local/state/revdeck/devcontainer/run` (агентский сокет) и
`~/.local/state/revdeck/devcontainer/state` (только чтение, info-`daemon.json`: capabilities и агентский токен, без токена UI) и
выставляет:

```json
{
  "REVDECK_RUNTIME_DIR": "/run/revdeck",
  "REVDECK_STATE_DIR": "/var/lib/revdeck",
  "REVDECK_DEV_CONTAINER": "1",
  "REVDECK_UI_HOST": "host.docker.internal"
}
```

В `devcontainer.json` источники mounts записываются через
`${localEnv:HOME}${localEnv:USERPROFILE}`, а не абсолютным домашним путём, поэтому общий файл
репозитория подходит всем разработчикам. Чужие mounts, переменные окружения, `runArgs`, комментарии
и ключи сохраняются; revdeck управляет только двумя своими mounts и ключами `REVDECK_*`.

`REVDECK_HOST_ROOT` закрывает разрыв путей между сторонами: демон читает `.revdeck.yml` и документы
правил на хосте, а контейнер видит ту же рабочую копию в `/workspaces/...`. `--write` записывает
`${localWorkspaceFolder}`; клиент devcontainer раскрывает его в путь открытой папки на хосте, поэтому
личный путь не коммитится. Если репозиторий — подпапка открытого workspace, задайте
`REVDECK_HOST_ROOT` вручную (например, `${localWorkspaceFolder}/subdir`). CLI и MCP-сервер в
контейнере заменяют свой путь (и пути внутри него) на путь хоста перед `reviews.open`,
`reviews.remoteList` и `projects.register`. Без этого ревью всё равно открывается (платформенные
вызовы идут на хосте), но UI показывает автообнаружение и предупреждение «каталог не виден» вместо
конфига проекта. Ревью, открытые до появления маппинга, хранят путь контейнера — откройте их заново.

Демон создаёт сокет моста при старте. На хосте выполните `revdeck daemon restart`, затем пересоберите
контейнер. В контейнере revdeck никогда не запускает свой демон: если сокет недоступен, команда
падает с ошибкой `DEVCONTAINER` и подсказкой. `revdeck doctor` не ищет `glab`/`gh` в контейнере.

На macOS с Docker Desktop Unix-сокет хоста не пробрасывается. Мост агентский: разрешены только
`read`/`draft`, токена UI в его `daemon.json` нет. UI открывается на хосте, контейнер использует
смонтированный сокет. Если сокет недоступен, задайте `REVDECK_URL` + `REVDECK_TOKEN` из
пользовательского окружения (агентский токен); автоматического HTTP-fallback с токеном UI нет.

На Linux при недоступном сокете действует тот же `REVDECK_URL` + `REVDECK_TOKEN`. Не передавайте
токен UI в контейнер; `--host 0.0.0.0` нужен для браузера на другой доверенной машине, а не для
расширения прав агента.

`revdeck devcontainer --write` добавляет `REVDECK_*` в MCP-сервер `revdeck` в `.mcp.json` и
`.cursor/mcp.json` внутри репозитория. Исключение — `REVDECK_HOST_ROOT`: `${localEnv:...}` и
`${localWorkspaceFolder}` раскрываются только в `devcontainer.json`, поэтому переменная задаётся в
`containerEnv`/`remoteEnv`, а MCP-сервер наследует её. Пользовательский MCP вне репозитория нужно
снабдить теми же переменными вручную (`REVDECK_HOST_ROOT` — абсолютным путём), иначе он может поднять
второй демон в контейнере.

Пользователь контейнера должен иметь доступ к сокету моста (сокет `0666` в смонтированном каталоге
`0755`; методы ограничены капабилити `read`/`draft`). UI открывается на хосте через `revdeck ui`;
токен UI в контейнер не передаётся.

Запасные варианты:

1. `REVDECK_URL=http://host.docker.internal:<port>` и `REVDECK_TOKEN=<agent-scoped-token>` —
   HTTP-транспорт, демон на хосте запущен с `--host 0.0.0.0`; токен агентский, не токен UI.
2. `revdeck export <N>` на хосте и `revdeck import <N>` в контейнере — файловый мост.

## Несколько проектов и devcontainer'ы

Каждый репозиторий — отдельный проект. `.mcp.json` (или `.cursor/mcp.json`) внутри репозитория
привязывает MCP-сервер к этому репозиторию; сервер определяет проект по своему root'у и показывает
только его ревью. При отдельном devcontainer'е на репозиторий каждый контейнер монтирует общий мост
к демону хоста и остаётся в скоупе своей рабочей копии.

Для мульти-root workspace с несколькими репозиториями добавьте отдельную запись MCP-сервера на
каждый проект с явным `REVDECK_ROOT` и уникальным именем. Сервер не принимает `root` и override
проекта от агента, поэтому одна сессия не откроет ревью другого проекта. `revdeck projects`
показывает реестр; `revdeck projects add <path>` регистрирует репозиторий до первого ревью.

Кросс-проектная работа идёт через явную фичу (выше); вне фичи чужое ревью отклоняется с подсказкой
открыть отдельную сессию. См. [возможности](capabilities.md#фичи).

## Сессии фич

Project-сессия ограничена одним репозиторием. Чтобы один агент ревьюил фичу из нескольких проектов,
запустите MCP-сервер из репозитория-участника с:

```bash
REVDECK_FEATURE=ft-a1b2c3 revdeck mcp
```

В MCP-конфиге это значение `REVDECK_FEATURE` в `env` сервера `revdeck`. Сервер проверяет, что
текущий проект входит в фичу, и расширяет скоуп только до её ревью. Черновики
можно писать в любого участника; публикация всё равно требует отдельного подтверждения по каждому
ревью. Состав фичи создаёт человек в UI или CLI, никогда не агент.

В devcontainer'е правило то же: репозиторий контейнера должен быть участником фичи, а сервер
обращается к демону хоста через тот же мост. Общий контекст — данные ревью и объявленные в
`context.sources` профильные файлы рабочих копий участников; symlink-пути за пределы корня
участника отклоняются. Произвольные исходники других репозиториев не читаются.

## Проверка

```bash
revdeck doctor
```

Показывает найденные бинарники, авторизацию `glab`/`gh`, состояние демона, пути, которые видит сам
демон, и проектный MCP-конфиг. В devcontainer проверяет демон хоста, а не ищет `glab`/`gh` внутри.
