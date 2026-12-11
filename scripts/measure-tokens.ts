#!/usr/bin/env tsx
/**
 * Бюджет промпта revdeck: сколько байт и примерно токенов стоит одна сессия ревью.
 *
 * Мерки детерминированные и офлайновые: MCP-схемы инструментов из `dist/mcp.js`, скилл-документы
 * из `skills/`, контекст из `renderContext` на встроенной фикстуре, diff — только по `--range`.
 *
 *   npm run measure:tokens
 *   npm run measure:tokens -- --range HEAD~2..HEAD
 *   npm run measure:tokens -- --json
 *
 * Токены — эвристика по числу символов (en/код ≈ 4, ru ≈ 2.6, JSON ≈ 3.8 символа на токен):
 * годится для сравнения релизов между собой, не для биллинга.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { renderContext, type RulesPayload } from '../src/context.js';
import type { ReviewView } from '../src/daemon/view.js';
import { parseUnifiedDiff, diffStats } from '../src/core/diff.js';
import { isLockFile } from '../src/core/glob.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHARS_PER_TOKEN = { en: 4, ru: 2.6, code: 3.6, json: 3.8 } as const;
type TextKind = keyof typeof CHARS_PER_TOKEN;

const estimate = (bytes: number, kind: TextKind): number => Math.round(bytes / CHARS_PER_TOKEN[kind]);
const size = (file: string): number => statSync(file).size;

interface Row {
    section: string;
    label: string;
    bytes: number;
    tokens: number;
}

function arg(name: string): string | null {
    const index = process.argv.indexOf(name);
    return index === -1 ? null : (process.argv[index + 1] ?? null);
}

function newestSourceMtime(dir: string): number {
    let newest = 0;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) newest = Math.max(newest, newestSourceMtime(full));
        else if (entry.name.endsWith('.ts')) newest = Math.max(newest, statSync(full).mtimeMs);
    }
    return newest;
}

/** Схемы MCP-инструментов попадают в каждый промпт проекта, поэтому меряются первыми. */
async function measureTools(): Promise<Row[]> {
    const bundle = path.join(root, 'dist', 'mcp.js');
    if (!existsSync(bundle)) {
        console.warn('! dist/mcp.js отсутствует: выполните npm run build:server');
        return [];
    }
    if (statSync(bundle).mtimeMs < newestSourceMtime(path.join(root, 'src'))) {
        console.warn('! dist/mcp.js старше src: выполните npm run build:server, иначе схемы неактуальны');
    }
    const transport = new StdioClientTransport({
        command: process.execPath,
        args: [bundle],
        cwd: root,
        env: { ...(process.env as Record<string, string>), REVDECK_ROOT: root },
        stderr: 'ignore',
    });
    const client = new Client({ name: 'measure-tokens', version: '0.0.0' });
    await client.connect(transport);
    try {
        const { tools } = await client.listTools();
        const rows: Row[] = tools.map((tool) => {
            const bytes = Buffer.byteLength(JSON.stringify(tool));
            return { section: 'tools', label: tool.name, bytes, tokens: estimate(bytes, 'json') };
        });
        const bytes = rows.reduce((sum, row) => sum + row.bytes, 0);
        return [...rows.sort((a, b) => b.bytes - a.bytes), { section: 'tools', label: `total (${rows.length})`, bytes, tokens: estimate(bytes, 'json') }];
    } finally {
        await client.close();
    }
}

/** Скилл агент читает в сессии ревью; ru-документы дороже en. */
function measureSkills(): Row[] {
    const rows: Row[] = [];
    for (const lang of ['en', 'ru'] as const) {
        const dir = path.join(root, 'skills', 'revdeck', lang);
        const read = (name: string): number => {
            const file = path.join(dir, name);
            return existsSync(file) ? size(file) : 0;
        };
        const review = ['SKILL.md', 'Review.md', 'Criteria.md', 'Rules.md', 'LanguageRules.md'].reduce((sum, name) => sum + read(name), 0);
        const feedback = ['SKILL.md', 'Feedback.md', 'Criteria.md', 'Rules.md', 'LanguageRules.md'].reduce((sum, name) => sum + read(name), 0);
        rows.push(
            { section: 'skills', label: `${lang} SKILL.md`, bytes: read('SKILL.md'), tokens: estimate(read('SKILL.md'), 'code') },
            { section: 'skills', label: `${lang} review set`, bytes: review, tokens: estimate(review, 'code') },
            { section: 'skills', label: `${lang} feedback set`, bytes: feedback, tokens: estimate(feedback, 'code') },
        );
    }
    return rows;
}

function fixture(): ReviewView {
    const files = Array.from({ length: 30 }, (_, index) => ({
        path: index === 29 ? 'package-lock.json' : `src/module-${index}/handler.ts`,
        oldPath: index === 29 ? 'package-lock.json' : `src/module-${index}/handler.ts`,
        status: 'modified' as const,
        binary: false,
        additions: 20,
        deletions: 5,
    }));
    const note = {
        id: 'n1',
        author: 'reviewer',
        createdAt: '2026-01-01T00:00:00Z',
        body: 'The response check here does not handle an empty array: when the provider returns null the branch throws. Normalize in the adapter or handle null before the call, and add a test for the empty response.',
    };
    const threads = Array.from({ length: 15 }, (_, index) => ({
        id: `thread-${index}`,
        path: files[index]!.path,
        line: 10 + index,
        resolved: index % 3 === 0,
        notes: [note, note, note],
        snippet: [{ kind: ' ' as const, text: 'const value = input.value;' }],
    }));
    const findings = Array.from({ length: 10 }, (_, index) => ({
        id: `f${index}`,
        level: 'minor' as const,
        file: files[index]!.path,
        line: 5,
        title: 'Missing null check before use',
        body: 'If the provider returns null the branch throws.',
        status: 'draft' as const,
        rule: '§6 Error handling',
    }));
    const stats = { files: files.length, additions: 600, deletions: 150 };
    return {
        id: 'measure:fixture',
        info: {
            ref: { platform: 'gitlab', host: 'gitlab.example.com', project: 'acme/proj', number: 1 },
            title: 'Fixture review',
            description: '',
            author: 'author',
            authorName: 'Author',
            state: 'opened',
            draft: false,
            sourceBranch: 'feature',
            targetBranch: 'main',
            webUrl: '',
            commit: { base: 'a'.repeat(40), start: 'b'.repeat(40), head: 'c'.repeat(40) },
            updatedAt: '2026-01-01T00:00:00Z',
            stats,
            merge: { state: 'clean', targetBranch: 'main', targetSha: 'd'.repeat(40) },
        },
        files,
        threads,
        findings,
        drafts: [],
        notes: [],
        summary: null,
        decisions: {},
        user: null,
        syncedAt: '2026-01-01T00:00:00Z',
        errors: [],
        stats,
        stale: false,
    } as unknown as ReviewView;
}

const summary = (review: ReviewView) => ({
    title: 'Fixture review',
    scope: 'measurement',
    summary: 'Fixture summary for the prompt budget.',
    changes: ['change one', 'change two'],
    focus: ['focus'],
    coverage: [...review.files.map((file) => `reviewed: ${file.path}`), 'tests: ledger rejection — covered — tests/service.test.ts:1580 — error path not asserted'],
    unknowns: ['checks were not run'],
    duplicates: [],
    ruleCandidates: [],
});

function measureContext(): Row[] {
    const base = fixture();
    const agentsFile = path.join(root, 'AGENTS.md');
    const rulesText = existsSync(agentsFile) ? readFileSync(agentsFile, 'utf8') : 'Project rules.';
    const rules = (language: 'en' | 'ru'): RulesPayload => ({
        markdown: `# Project rules\n\n## General rules\n\n${rulesText}\n`,
        configPath: '.revdeck.yml',
        warnings: [],
        checks: [{ id: 'types', name: 'types', argv: ['npm', 'run', 'typecheck'], consent: false, matched: true }],
        language,
        maxBytes: 200_000,
        agents: 3,
        roles: [],
    });
    const rows: Row[] = [];
    for (const language of ['en', 'ru'] as const) {
        const options = { scenario: 'review' as const, language, maxBytes: 200_000 };
        const plain = renderContext(base, rules(language), options);
        const busy = renderContext({ ...base, summary: summary(base) } as unknown as ReviewView, rules(language), options);
        const worker = renderContext(base, rules(language), { ...options, role: 'tests', shard: { index: 1, count: 3 } });
        const kind: TextKind = language === 'en' ? 'en' : 'ru';
        rows.push(
            { section: 'context', label: `${language} 30 files + threads, no summary`, bytes: Buffer.byteLength(plain), tokens: estimate(Buffer.byteLength(plain), kind) },
            { section: 'context', label: `${language} 30 files + threads, ledger summary`, bytes: Buffer.byteLength(busy), tokens: estimate(Buffer.byteLength(busy), kind) },
            { section: 'context', label: `${language} tests worker 1/3`, bytes: Buffer.byteLength(worker), tokens: estimate(Buffer.byteLength(worker), kind) },
        );
    }
    return rows;
}

/**
 * Diff по явному диапазону: сам diff дешевле, чем полные файлы из него.
 * `working` — незакоммиченные изменения отслеживаемых файлов (без untracked).
 */
function measureDiff(range: string): Row[] {
    const spec = range === 'working' ? [] : [range];
    // Явные префиксы: `diff.mnemonicPrefix` даёт i/ и w/ для рабочей копии, и пути перестают
    // совпадать с файлами на диске (так же делает `git.ts` для ревью ветки).
    const patch = execFileSync('git', ['diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', ...spec], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
    const files = parseUnifiedDiff(patch);
    const stats = diffStats(files);
    const bytes = Buffer.byteLength(patch);
    let full = 0;
    let lock = 0;
    for (const file of files) {
        const absolute = path.join(root, file.path);
        if (!existsSync(absolute)) continue;
        const sizeBytes = size(absolute);
        full += sizeBytes;
        if (isLockFile(file.path)) lock += sizeBytes;
    }
    return [
        { section: 'diff', label: `${range === 'working' ? 'working tree' : range}: ${stats.files} files, ${stats.additions}+/${stats.deletions}-`, bytes, tokens: estimate(bytes, 'code') },
        { section: 'diff', label: 'full files (read completely)', bytes: full, tokens: estimate(full, 'code') },
        { section: 'diff', label: `↳ lock files (delta only)`, bytes: lock, tokens: estimate(lock, 'code') },
    ];
}

const rows: Row[] = [...measureSkills(), ...measureContext()];
rows.push(...(await measureTools()));
const range = arg('--range');
if (range) rows.push(...measureDiff(range));

if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ rows, charsPerToken: CHARS_PER_TOKEN, generatedAt: new Date().toISOString() }, null, 2));
} else {
    let section = '';
    for (const row of rows) {
        if (row.section !== section) {
            section = row.section;
            console.log(`\n${section}`);
        }
        console.log(`  ${row.label.padEnd(44)} ${String(row.bytes).padStart(8)} B  ~${String(row.tokens).padStart(7)} tok`);
    }
    console.log('\nTokens are a chars-per-token estimate; compare releases, not bills.');
    if (!range) console.log('Diff is not measured by default: pass --range <a..b> or --range working (untracked files excluded).');
}
