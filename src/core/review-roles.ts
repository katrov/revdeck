import type { Locale } from './locale.js';

/** Встроенные роли; id используется в `.revdeck.yml`. */
export const REVIEW_ROLE_IDS = [
    'correctness',
    'architecture',
    'design',
    'tests',
    'security',
    'performance',
    'compatibility',
    'docs',
    'concurrency',
    'ux',
    'data',
    'api',
    'dependencies',
    'observability',
    'build',
    'privacy',
    'general',
    'verifier',
] as const;

export type BuiltinReviewRoleId = (typeof REVIEW_ROLE_IDS)[number];

export const DEFAULT_REVIEW_ROLES: string[] = ['correctness', 'architecture', 'design', 'tests'];

export interface ReviewRole {
    /** Номера разделов Criteria.md, на которые опирается роль. */
    criteria: string[];
    title: { ru: string; en: string };
    focus: { ru: string; en: string };
    /**
     * `shard` (по умолчанию) — линза проходит по каждому шарду diff;
     * `full` — линза смотрит весь diff целиком (архитектура, оценка решения,
     * верификатор, общее ревью) и шардиться не может.
     */
    scope?: 'shard' | 'full';
    /** Протокол роли, если он отличается от обычного поиска замечаний. */
    instructions?: { ru: string; en: string };
}

export interface ResolvedReviewRole {
    id: string;
    title: string;
    description: string;
    criteria: string[];
    scope: 'shard' | 'full';
    instructions: string;
}

export const REVIEW_ROLES: Record<BuiltinReviewRoleId, ReviewRole> = {
    correctness: {
        criteria: ['6', '10'],
        title: { ru: 'Корректность', en: 'Correctness' },
        focus: { ru: 'логика, граничные случаи, ошибки, null/undefined, async и состояние', en: 'logic, edge cases, errors, null/undefined, async and state' },
    },
    architecture: {
        criteria: ['3', '4', '5', '7'],
        title: { ru: 'Архитектура', en: 'Architecture' },
        focus: { ru: 'слои и зависимости, ответственность, связность, прецеденты и ADR', en: 'layers and dependencies, responsibility, coupling, precedents and ADRs' },
        scope: 'full',
    },
    design: {
        criteria: ['11', '7', '5'],
        title: { ru: 'Альтернативы и решение', en: 'Alternatives and design' },
        focus: { ru: 'другие варианты, соответствие архитектуре, что усложнится дальше, нужен ли ADR', en: 'alternatives, architectural fit, what gets harder next, whether an ADR is needed' },
        scope: 'full',
        instructions: {
            ru:
                'Ты оцениваешь решение в целом, а не отдельные строки. Отвечай по разделу 11 Criteria.md: ' +
                '(1) решает ли MR задачу тем способом, который предусматривает архитектура, и в нужных ли слоях лежит код; ' +
                '(2) какие альтернативы были доступны в существующем коде и почему выбранный вариант лучше или хуже — ' +
                'если альтернатива явно лучше по правилам, это замечание уровня «важно», если спорно — «вопрос»; ' +
                '(3) что усложнится при следующих изменениях (новая точка дублирования, неявная связь слоёв, рост legacy, новая зависимость); ' +
                '(4) что сделано хорошо и стоит сохранить; (5) нужен ли ADR (раздел 7). ' +
                'Проверь решение и с позиции «защитника» (почему выбор оправдан), и с позиции «нападающего» (какой сценарий сломается или подорожает). ' +
                'Находку без `file:line` не выставляй: разбор верни лиду отдельным блоком, а не списком замечаний.',
            en:
                'You judge the solution as a whole, not individual lines. Answer per section 11 of Criteria.md: ' +
                '(1) does the MR solve the task the way the architecture provides, and does the code live in the right layers; ' +
                '(2) which alternatives were available in the existing code and why the chosen one is better or worse — ' +
                'a clearly better alternative under the rules is a `major` finding, a debatable one is a `question`; ' +
                '(3) what gets harder with future changes (a new duplication point, an implicit link between layers, legacy growth, a new dependency); ' +
                '(4) what is done well and should be kept; (5) whether an ADR is needed (section 7). ' +
                'Examine the solution both as a defender (why the choice is justified) and as an attacker (what scenario will break or get more expensive). ' +
                'Do not raise a finding without `file:line`: return the assessment to the lead as a separate block, not as a findings list.',
        },
    },
    tests: {
        criteria: ['8'],
        title: { ru: 'Тесты', en: 'Tests' },
        focus: { ru: 'сценарии и покрытие, assertions, отсутствующие проверки и нестабильные тесты', en: 'scenarios and coverage, assertions, missing checks and flaky tests' },
        instructions: {
            ru:
                'Ты оцениваешь тесты и сценарии, которые они покрывают, а не только их наличие. ' +
                'Для каждого изменённого поведения сформулируй сценарий «вход → наблюдаемый результат» и найди тест, который его утверждает. ' +
                'Для каждого добавленного или изменённого теста проверь: какой assertion ловит новое поведение, упал бы тест при откате кода до изменения, ' +
                'не проверяет ли он только мок, снимок неизменившегося вывода или старую ветку. ' +
                'Для удалённого, ослабленного (`skip`, `.only`, снятый assertion) или заглушечного теста назови сценарий, который остался без защиты. ' +
                'Итог верни лиду строками реестра: `tests: <сценарий> — covered|partial|missing — <тест file:line> — <что не покрыто>`. ' +
                'Для сценария без теста укажи риск и уровень «вопрос»: без сценария находку не выставляй. ' +
                'Если тестов нет или проверить их не удалось, верни строку `tests: не проверялось — <причина>`.',
            en:
                'You judge the tests and the scenarios they cover, not just their presence. ' +
                'For every changed behavior state the scenario “input → observable result” and find the test that asserts it. ' +
                'For every added or changed test check: which assertion catches the new behavior, would the test fail when the change is reverted, ' +
                'and does it assert only a mock, a snapshot of unchanged output or an unchanged branch. ' +
                'For a deleted, weakened (`skip`, `.only`, removed assertion) or stubbed test, name the scenario left without protection. ' +
                'Return the ledger to the lead as `tests:` lines: `tests: <scenario> — covered|partial|missing — <test file:line> — <what is not covered>`. ' +
                'For a scenario without a test, give the risk and the level `question`: do not raise a finding without a scenario. ' +
                'If there are no tests or they could not be checked, return `tests: not checked — <reason>`.',
        },
    },
    security: {
        criteria: ['10'],
        title: { ru: 'Безопасность', en: 'Security' },
        focus: { ru: 'авторизация, валидация ввода, секреты, инъекции, shell и опасные права', en: 'authorization, input validation, secrets, injections, shell and dangerous permissions' },
        instructions: {
            ru: 'Ищи угрозы, а не стиль: авторизация/аутентификация, валидация и санитизация ввода, секреты и токены, инъекции (SQL, shell, template, XSS), небезопасные права и десериализация. Для каждой угрозы назови точку входа и наблюдаемый сценарий эксплуатации; без сценария — «вопрос». Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Look for threats, not style: authorization/authentication, input validation and sanitization, secrets and tokens, injections (SQL, shell, template, XSS), unsafe permissions and deserialization. For each threat name the entry point and an observable exploitation scenario; without a scenario, make it a `question`. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    performance: {
        criteria: ['10'],
        title: { ru: 'Производительность', en: 'Performance' },
        focus: { ru: 'сложность, N+1, лишние аллокации, кеширование и блокирующие операции', en: 'complexity, N+1, extra allocations, caching and blocking operations' },
        instructions: {
            ru: 'Ищи измеримое, а не «микрооптимизацию»: N+1 запросы, лишние аллокации, блокирующие операции в UI, подписки на весь стор ради пары полей. Указывай горячий путь; без измерения — «вопрос». Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Look for what is measurable, not micro-optimization: N+1 queries, extra allocations, blocking work in the UI, subscribing to a whole store for a couple of fields. Point at the hot path; without a measurement, use `question`. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    compatibility: {
        criteria: ['6', '7'],
        title: { ru: 'Совместимость', en: 'Compatibility' },
        focus: { ru: 'публичный API, обратная совместимость, миграции и изменения конфигов', en: 'public API, backward compatibility, migrations and config changes' },
        instructions: {
            ru: 'Проверяй публичные контракты и обратную совместимость: изменение сигнатур и форматов, миграции схем, конфиги, удаление/переименование API. Для каждого ломающего изменения назови потребителя и миграционный путь. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check public contracts and backward compatibility: signature and format changes, schema migrations, configs, API removals/renames. For each breaking change name the consumer and the migration path. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    docs: {
        criteria: ['9'],
        title: { ru: 'Документация', en: 'Documentation' },
        focus: { ru: 'документация, конфиги, CHANGELOG и согласованность AI-инструкций', en: 'documentation, configs, CHANGELOG and consistency of AI instructions' },
        instructions: {
            ru: 'Проверяй размещение и полноту знания: язык, канонический источник, дубли, CHANGELOG, адаптеры skills, TSDoc. Замечание только если документ/правило реально нарушено. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check placement and completeness of knowledge: language, canonical source, duplicates, CHANGELOG, skill adapters, TSDoc. Raise only when a document/rule is actually violated. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    concurrency: {
        criteria: ['10'],
        title: { ru: 'Конкурентность', en: 'Concurrency' },
        focus: { ru: 'гонки, блокировки, идемпотентность, retries и отмена операций', en: 'races, locks, idempotency, retries and cancellation' },
        instructions: {
            ru: 'Ищи гонки, блокировки, идемпотентность, retries и отмену: повторные вызовы, устаревший ответ, перетирающий новый, утечка подписок/таймеров. Для каждой гонки опиши чередование, которое её проявляет. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Look for races, locks, idempotency, retries and cancellation: repeated calls, a stale response overwriting a newer one, leaked subscriptions/timers. For each race describe the interleaving that triggers it. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    ux: {
        criteria: ['9', '10'],
        title: { ru: 'UX и доступность', en: 'UX and accessibility' },
        focus: { ru: 'состояния UI, доступность, ошибки и поведение на узких экранах', en: 'UI states, accessibility, errors and narrow-screen behavior' },
        instructions: {
            ru: 'Проверяй состояния UI, доступность (фокус, ARIA, контраст), обработку ошибок и узкие экраны. Замечание — только со сценарием, который ломает пользовательский путь. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check UI states, accessibility (focus, ARIA, contrast), error handling and narrow screens. Raise only with a scenario that breaks a user path. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    data: {
        criteria: ['3', '10'],
        title: { ru: 'Данные и миграции', en: 'Data and migrations' },
        focus: { ru: 'схемы, миграции, хранение, обратная совместимость данных', en: 'schemas, migrations, storage and data backward compatibility' },
        instructions: {
            ru: 'Проверяй схемы, миграции и хранение: обратная совместимость данных, ап/даунгрейд, уникальные индексы, массовые обновления. Для каждой миграции назови, что случится на старых данных. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check schemas, migrations and storage: data backward compatibility, upgrade/downgrade, unique indexes, bulk updates. For each migration name what happens to old data. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    api: {
        criteria: ['6', '7'],
        title: { ru: 'Публичный API', en: 'Public API' },
        focus: { ru: 'контракты, версионирование API, обработка ошибок и совместимость клиентов', en: 'contracts, API versioning, error handling and client compatibility' },
        instructions: {
            ru: 'Проверяй публичные контракты: версионирование, обработка ошибок, совместимость клиентов, разбор OpenAPI/proto. Для каждого изменения контракта назови ломающего клиента. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check public contracts: versioning, error handling, client compatibility, OpenAPI/proto parsing. For each contract change name the client it breaks. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    dependencies: {
        criteria: ['3', '10'],
        title: { ru: 'Зависимости', en: 'Dependencies' },
        focus: { ru: 'версии, лицензии, supply chain и лишние зависимости', en: 'versions, licenses, supply chain and unnecessary dependencies' },
        instructions: {
            ru: 'Проверяй зависимости: версии и lock-файлы, лицензии, supply chain, лишние/дублирующие пакеты. Замечание — только с конкретным риском (CVE, конфликт версий, раздувание бандла). Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check dependencies: versions and lockfiles, licenses, supply chain, redundant/duplicate packages. Raise only with a concrete risk (CVE, version conflict, bundle bloat). Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    observability: {
        criteria: ['9', '10'],
        title: { ru: 'Наблюдаемость', en: 'Observability' },
        focus: { ru: 'логи, метрики, трейсы, ошибки и отсутствие диагностики', en: 'logs, metrics, traces, errors and missing diagnostics' },
        instructions: {
            ru: 'Проверяй диагностику: логи, метрики, трейсы, сообщения об ошибках, отсутствие диагностики на новых путях. Замечание — если отказ нельзя будет локализовать. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check diagnostics: logs, metrics, traces, error messages, missing observability on new paths. Raise when a failure could not be localized. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    build: {
        criteria: ['8', '9'],
        title: { ru: 'Сборка и CI', en: 'Build and CI' },
        focus: { ru: 'CI, сборка, упаковка, кеши и воспроизводимость', en: 'CI, builds, packaging, caches and reproducibility' },
        instructions: {
            ru: 'Проверяй CI и сборку: пайплайны, кеши, воспроизводимость, упаковку, проверки на коде ветки. Не запускай команды без подтверждения человека. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check CI and build: pipelines, caches, reproducibility, packaging, checks running branch code. Do not run commands without the human confirming. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    privacy: {
        criteria: ['9', '10'],
        title: { ru: 'Приватность', en: 'Privacy' },
        focus: { ru: 'PII, хранение персональных данных, логи и утечки', en: 'PII, personal data storage, logs and leaks' },
        instructions: {
            ru: 'Проверяй персональные данные: сбор, хранение, логи, передачу и утечки PII. Для каждого случая назови, что именно утекает и кому. Каждое замечание — с `file:line`, сценарием и полем `lens`; выжимку (что проверил и что не смог) верни лиду.',
            en: 'Check personal data: collection, storage, logging, transfer and PII leaks. For each case name what leaks and to whom. Every finding carries `file:line`, a scenario and the `lens` field; return a summary of what you checked and could not to the lead.',
        },
    },
    verifier: {
        criteria: ['7', '12'],
        title: { ru: 'Верификатор', en: 'Verifier' },
        focus: {
            ru: 'подтвердить или опровергнуть каждого кандидата по строке и правилу',
            en: 'confirm or refute every candidate against the line and the rule',
        },
        scope: 'full',
        instructions: {
            ru: 'Ты не ищешь новые замечания. На вход тебе дают JSON кандидатов от лид-агента. Для каждого верни verdict: confirmed | refuted | needs-evidence, одну строку причины и цитату — строку из файла или раздел правила. refuted ставь, если строки нет, сценарий не воспроизводится, правило не применимо или уровень завышен. Новые замечания не добавляй; сомнение оформляй как needs-evidence.',
            en: 'You do not search for new findings. The lead agent gives you a JSON array of candidates. For each one return a verdict: confirmed | refuted | needs-evidence, a one-line reason, and a citation — the file line or the rule section. Use refuted when the line does not exist, the scenario does not reproduce, the rule does not apply, or the level is inflated. Do not add new findings; record doubt as needs-evidence.',
        },
    },
    general: {
        criteria: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
        title: { ru: 'Общее ревью', en: 'General review' },
        focus: { ru: 'полное ревью по всем разделам Criteria.md', en: 'full review across all Criteria.md sections' },
        scope: 'full',
    },
};

/** Роли для фактического числа агентов: короткий список циклически повторяется. */
export function effectiveRoleIds(agents: number, roles: string[]): string[] {
    const base = roles.length ? roles : DEFAULT_REVIEW_ROLES;
    return Array.from({ length: agents }, (_, index) => base[index % base.length]!);
}

export function resolveReviewRole(
    id: string,
    language: Locale,
    custom: Record<string, { title: string; description: string; criteria: string[]; focus?: string; instructions?: string }> = {},
): ResolvedReviewRole | null {
    if (id in REVIEW_ROLES) {
        const role = REVIEW_ROLES[id as BuiltinReviewRoleId];
        return {
            id,
            title: role.title[language],
            description: role.focus[language],
            criteria: role.criteria,
            scope: role.scope ?? 'shard',
            instructions: role.instructions?.[language] ?? '',
        };
    }
    const role = custom[id];
    if (!role) return null;
    return {
        id,
        title: role.title,
        description: role.description,
        criteria: role.criteria,
        scope: 'shard',
        instructions: role.instructions ?? '',
    };
}

export function roleCriteriaText(role: ResolvedReviewRole): string {
    return role.criteria.length ? `§${role.criteria.join(', §')}` : '';
}
