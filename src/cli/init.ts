import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { findRepoRoot, packageRoot } from '../core/paths.js';
import { gitRemote } from '../core/git.js';
import { loadConfig } from '../core/config.js';
import { redactLine } from '../core/redact.js';
import { tr, type Locale } from '../core/locale.js';
import { resolveExecutable } from '../core/exec.js';
import { writers } from './format.js';

export interface InitOptions {
    force: boolean;
    adapters: string[];
    noService: boolean;
    locale: Locale;
    outputLanguage: 'auto' | 'ru' | 'en';
    /** Явный провайдер; иначе платформа remote'а, иначе GitLab. */
    provider?: 'auto' | 'gitlab' | 'github';
}

interface McpConfig {
    command: string;
    args: string[];
    env?: Record<string, string>;
}

function mcpServer(locale: Locale): McpConfig {
    // npx работает и без глобальной установки; версия подтягивается при первом запуске.
    return { command: 'npx', args: ['-y', 'revdeck', 'mcp'], env: { REVDECK_LANG: locale } };
}

/**
 * Провайдер для нового конфига. Явный флаг важнее remote'а, а GitLab — безопасный
 * дефолт для self-hosted GitLab, который не распознаётся по имени хоста.
 */
function initProvider(remote: 'gitlab' | 'github' | null, requested: InitOptions['provider']): 'gitlab' | 'github' | 'auto' {
    if (requested && requested !== 'auto') return requested;
    return remote ?? 'gitlab';
}

export async function runInit(rootInput: string, options: InitOptions): Promise<void> {
    const root = findRepoRoot(rootInput);
    writers.out(`${tr('проект', 'project')}: ${root}`);
    const remote = await gitRemote(root);
    const configFile = path.join(root, '.revdeck.yml');
    if (existsSync(configFile) && !options.force) {
        writers.out(`✔ ${tr('конфиг уже есть', 'config already exists')}: ${path.relative(root, configFile)}`);
    } else {
        let sources: string[] = [];
        try {
            sources = (await loadConfig(root)).config.rules.sources;
        } catch (error) {
            // Старый/битый конфиг не должен мешать перезаписи через --force.
            writers.err(`! ${tr('существующий конфиг не читается', 'existing config cannot be read')}: ${describeError(error)}`);
        }
        const lines = [
            tr('# Конфигурация revdeck. Схема: docs/configuration.md', '# revdeck configuration. Schema: docs/configuration.md'),
            'version: 1',
            'provider:',
            `  type: ${initProvider(remote?.platform ?? null, options.provider)}`,
            ...(remote ? [`  host: ${remote.host}`, `  project: ${remote.project}`] : ['  # host: gitlab.example.com', '  # project: group/project']),
            'output:',
            tr('  # auto — язык описания MR/обсуждений, либо явно ru/en', '  # auto — MR/thread language, or explicit ru/en'),
            `  language: ${options.outputLanguage}`,
            'review:',
            tr('  # Число независимых ревьюеров и их роли; роли короче agents повторяются.', '  # Number of independent reviewers and their roles; shorter role lists repeat.'),
            '  agents: 3',
            '  roles:',
            '    - correctness',
            '    - architecture',
            '    - tests',
            tr('  # customRoles:', '  # customRoles:'),
            tr('  #   accessibility:', '  #   accessibility:'),
            tr('  #     title: "Доступность"', '  #     title: "Accessibility"'),
            tr('  #     description: "Клавиатура, ARIA, контраст."', '  #     description: "Keyboard, ARIA, contrast."'),
            'rules:',
            tr('  # Документы с правилами. Если пусто — ищутся AGENTS.md, CLAUDE.md, CONTRIBUTING.md, docs/*.', '  # Rule documents. When empty, AGENTS.md, CLAUDE.md, CONTRIBUTING.md and docs/* are discovered.'),
            ...(sources.length ? ['  sources:', ...sources.map((item) => `    - ${item}`)] : [tr('  # Документы перечисляются здесь; пустой список включает автообнаружение.', '  # List documents here; an empty list enables auto-discovery.'), '  sources: []']),
            '  # map:',
            '  #   - match: "src/**"',
            tr('  #     docs: ["docs/Architecture.md", "docs/Styleguide.md#Базовый стиль"]', '  #     docs: ["docs/Architecture.md", "docs/Styleguide.md#Base style"]'),
            'publish:',
            '  requireApproval: true',
            '  maxComments: 50',
            '',
        ];
        await writeFile(configFile, lines.join('\n'), { mode: 0o644 });
        writers.out(`✔ ${tr('создан', 'created')} ${path.relative(root, configFile)}`);
    }

    await ensureGitignore(root);
    const adapters = options.adapters.length ? options.adapters : detectAdapters(root);
    const mcp = mcpServer(options.locale);
    for (const adapter of adapters) {
        await installAdapter(root, adapter, mcp, options.locale);
    }
    writers.out(
        tr(
            'Скилл и процедуры отдаёт MCP (инструмент revdeck_skill); файлы в проект не копируются.',
            'The skill and procedures are served over MCP (the revdeck_skill tool); no files are copied into the project.',
        ),
    );

    if (!options.noService) {
        writers.out('');
        writers.out(tr('Демон запускается автоматически при первой команде.', 'The daemon starts automatically on the first command.'));
        writers.out(tr('Автозапуск при входе в систему: revdeck daemon install', 'Auto-start on login: revdeck daemon install'));
    }
    writers.out('');
    writers.out(tr('Дальше:', 'Next:'));
    writers.out('  revdeck doctor');
    writers.out(`  revdeck review ${tr('<номер>', '<number>')}   ${tr('чужой MR', "someone else's MR")}`);
    writers.out(`  revdeck feedback ${tr('<номер>', '<number>')} ${tr('свой MR', 'your MR')}`);
    writers.out(`  revdeck open ${tr('<номер или ссылка>', '<number or URL>')}   ${tr('без сценария', 'no scenario')}`);
    writers.out('  revdeck ui');
}

interface AdapterSpec {
    /** Файл проектного MCP-конфига; харнесс, читающий MCP из профиля, его не требует. */
    mcp?: string;
}

/**
 * Скилл и процедуры отдаёт MCP (`revdeck_skill`), поэтому `init` пишет в проект
 * только MCP-конфиг — и только для харнессов, которые читают его из файла.
 */
const SPECS: Record<string, AdapterSpec> = {
    agents: {},
    dsh: {},
    claude: { mcp: '.mcp.json' },
    cursor: { mcp: '.cursor/mcp.json' },
    codex: {},
    gemini: {},
    opencode: {},
    copilot: {},
};

function detectAdapters(root: string): string[] {
    const adapters = new Set<string>(['agents']);
    if (existsSync(path.join(root, '.claude')) || existsSync(path.join(root, 'CLAUDE.md'))) adapters.add('claude');
    if (existsSync(path.join(root, '.cursor'))) adapters.add('cursor');
    if (existsSync(path.join(root, '.codex')) || existsSync(path.join(root, 'AGENTS.md'))) adapters.add('codex');
    if (existsSync(path.join(root, '.github'))) adapters.add('copilot');
    if (existsSync(path.join(root, '.dsh')) || existsSync(path.join(root, 'dsh.yml'))) adapters.add('dsh');
    if (existsSync(path.join(root, '.gemini')) || existsSync(path.join(root, 'GEMINI.md'))) adapters.add('gemini');
    if (existsSync(path.join(root, '.opencode'))) adapters.add('opencode');
    return [...adapters];
}

async function installAdapter(root: string, adapter: string, mcp: McpConfig, locale: Locale): Promise<void> {
    const spec = SPECS[adapter];
    if (!spec) {
        writers.err(`! ${tr('неизвестный адаптер', 'unknown adapter')}: ${adapter} (${Object.keys(SPECS).join(', ')})`);
        return;
    }
    if (spec.mcp) await mergeMcpJson(path.join(root, spec.mcp), root, mcp);
    if (adapter === 'dsh') {
        // DSH читает MCP из профиля, поэтому вместо файла печатаем сниппет.
        writers.out(`  ${tr('DSH: подключите MCP в профиле (Cordis YAML):', 'DSH: add the MCP server to your profile (Cordis YAML):')}`);
        writers.out('    - id: mcp-revdeck');
        writers.out("      name: '@deepseek-ai/dsh-mcp-client'");
        writers.out('      config:');
        writers.out('        serverName: revdeck');
        writers.out('        transport: stdio');
        writers.out(`        command: ${mcp.command}`);
        writers.out(`        args: ${JSON.stringify(mcp.args)}`);
        writers.out('        env:');
        writers.out(`          REVDECK_LANG: ${locale}`);
        writers.out(`  ${tr('Команда /revdeck в DSH появится из плагина-обёртки; MCP-инструменты доступны сразу.', 'A /revdeck command in DSH requires a host plugin; the MCP tools are available immediately.')}`);
    }
}

async function mergeMcpJson(file: string, root: string, mcp: McpConfig): Promise<void> {
    let data: Record<string, unknown> = {};
    if (existsSync(file)) {
        try {
            data = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
        } catch {
            writers.err(`! ${path.relative(root, file)} ${tr('повреждён: не трогаю', 'is broken: leaving it untouched')}`);
            return;
        }
    }
    const servers = (data.mcpServers ?? {}) as Record<string, unknown>;
    const previous = servers['revdeck'];
    const previousEnv = previous && typeof previous === 'object' && 'env' in previous && previous.env && typeof previous.env === 'object'
        ? (previous.env as Record<string, string>)
        : {};
    servers['revdeck'] = { ...mcp, env: { ...previousEnv, ...(mcp.env ?? {}) } };
    data.mcpServers = servers;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
    writers.out(`✔ MCP: ${path.relative(root, file)}`);
}

async function ensureGitignore(root: string): Promise<void> {
    const file = path.join(root, '.gitignore');
    let current = existsSync(file) ? await readFile(file, 'utf8') : '';
    const entries = ['.revdeck/', '.revdeck.local.yml', '.revdeck.local.yaml'];
    const added: string[] = [];
    for (const entry of entries) {
        if (new RegExp(`(^|\\n)${entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(current)) continue;
        current += `${current && !current.endsWith('\n') ? '\n' : ''}${entry}\n`;
        added.push(entry);
    }
    if (!added.length) return;
    await writeFile(file, current);
    writers.out(tr(`✔ ${added.join(', ')} добавлены в .gitignore`, `✔ ${added.join(', ')} added to .gitignore`));
}

export async function installService(host?: string): Promise<string> {
    const glab = await resolveExecutable('glab');
    const gh = await resolveExecutable('gh');
    const envVars = [
        `PATH=${process.env.PATH ?? ''}`,
        ...(glab ? [`REVDECK_GLAB=${glab}`] : []),
        ...(gh ? [`REVDECK_GH=${gh}`] : []),
    ];
    const root = packageRoot();
    const daemon = path.join(root, 'dist', 'daemon.js');
    const hostArgs = host ? ` --host ${host}` : '';
    if (!existsSync(daemon)) throw new Error(tr('нет dist/daemon.js: сначала выполните npm run build', 'dist/daemon.js is missing: run npm run build first'));
    if (daemon.includes(`${path.sep}_npx${path.sep}`)) {
        writers.err(tr('! пакет запущен через npx: путь к демону может исчезнуть при очистке кеша.', '! running from an npx cache: the daemon path can be evicted.'));
        writers.err(tr('  для автозапуска установите глобально: npm install -g revdeck', '  install globally for auto-start: npm install -g revdeck'));
    }
    if (process.platform === 'linux') {
        const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(process.env.HOME || '', '.config'), 'systemd', 'user');
        await mkdir(dir, { recursive: true });
        const unit = path.join(dir, 'revdeck.service');
        await writeFile(
            unit,
            [
                '[Unit]',
                'Description=revdeck daemon',
                'After=default.target',
                '',
                '[Service]',
                `ExecStart=${process.execPath} ${daemon}${hostArgs}`,
                ...envVars.map((item) => `Environment="${systemdEscape(item)}"`),
                'Restart=on-failure',
                'RestartSec=2',
                '',
                '[Install]',
                'WantedBy=default.target',
                '',
            ].join('\n'),
        );
        writers.out(`✔ unit: ${unit}`);
        writers.out(tr('  включить: systemctl --user daemon-reload && systemctl --user enable --now revdeck', '  enable: systemctl --user daemon-reload && systemctl --user enable --now revdeck'));
        return unit;
    }
    if (process.platform === 'darwin') {
        const dir = path.join(process.env.HOME || '', 'Library', 'LaunchAgents');
        await mkdir(dir, { recursive: true });
        const file = path.join(dir, 'io.revdeck.daemon.plist');
        await writeFile(
            file,
            `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>io.revdeck.daemon</string>
<key>ProgramArguments</key><array><string>${process.execPath}</string><string>${daemon}</string>${host ? `<string>--host</string><string>${xmlEscape(host)}</string>` : ''}</array>
<key>EnvironmentVariables</key><dict>${envVars.map((item) => `<key>${xmlEscape(item.slice(0, item.indexOf('=')))}</key><string>${xmlEscape(item.slice(item.indexOf('=') + 1))}</string>`).join('')}</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
</dict></plist>
`,
        );
        writers.out(`✔ plist: ${file}`);
        writers.out(`  включить: launchctl load -w ${file}`);
        return file;
    }
    throw new Error(tr(`автозапуск не поддержан на ${process.platform}: запускайте revdeck daemon start`, `auto-start is not supported on ${process.platform}: run revdeck daemon start`));
}

export async function tailLog(lines = 80): Promise<string> {
    const { logPath } = await import('../core/paths.js');
    try {
        const text = await readFile(logPath(), 'utf8');
        return text.split('\n').slice(-lines).join('\n');
    } catch {
        return '';
    }
}

export function describeError(error: unknown): string {
    return redactLine(error instanceof Error ? error.message : error);
}

function systemdEscape(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%');
}

function xmlEscape(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
