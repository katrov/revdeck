#!/usr/bin/env tsx
/**
 * Аудит эффектов Svelte: ищет эффекты, которые читают состояние, которое сами же пишут.
 *
 * Такой эффект зависит от собственной записи и перезапускает себя после каждого
 * обновления. Именно так Overview ушёл в бесконечный поток /api/codeowners и
 * /api/readiness: guard `if (readinessLoading) return` читал флаг, который тут же
 * выставлялся в true.
 *
 * Сканирует ui/src: синхронную часть каждого $effect (остановка на await, вызовы
 * локальных функций разворачиваются, `untrack` намеренно не считается чтением),
 * и сравнивает прочитанные ячейки состояния с теми, что эффект пишет.
 *
 * Известные и разобранные вручную случаи перечислены в KNOWN_SAFE с объяснением,
 * почему они безопасны (условная запись, guard, запись в колбэке). Всё остальное —
 * новый риск: запуск с `--ci` завершится кодом 1.
 *
 *   npm run audit:effects          # отчёт
 *   npm run audit:effects -- --ci  # выход 1 при новых находках
 *   npm run audit:effects -- --json
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export interface EffectFinding {
    /** Путь относительно корня репозитория. */
    file: string;
    /** Номер строки в файле (не в блоке <script>). */
    line: number;
    reads: string[];
    writes: string[];
    /** Состояние, которое эффект и читает, и пишет. */
    overlap: string[];
    /** Начало тела эффекта — для отчёта. */
    body: string;
}

export interface KnownSafe {
    file: string;
    /** Пересечение чтения/записи; порядок не важен. */
    symbols: string[];
    /** Почему это не цикл. */
    reason: string;
}

/**
 * Разобранные вручную и безопасные случаи. Запись сходится за один прогон:
 * либо условие после записи становится ложным, либо состояние сравнивается
 * и не меняется, либо запись идёт в асинхронном продолжении/колбэке.
 * Ключ — файл плюс пересечение символов, а не номер строки: строки сдвигаются.
 */
export const KNOWN_SAFE: KnownSafe[] = [
    {
        file: 'ui/src/components/Diff.svelte',
        symbols: ['currentMatch'],
        reason: 'обнуляет счётчик поиска только когда он вне диапазона; 0 !== 0 не инвалидирует',
    },
    {
        file: 'ui/src/components/Diff.svelte',
        symbols: ['collapsedDirs'],
        reason: 'guard path === autoExpandedFile останавливает повторный прогон',
    },
    {
        file: 'ui/src/components/Findings.svelte',
        symbols: ['levelFilter', 'statusFilter'],
        reason: 'сбрасывает фильтр один раз, затем условие ложно',
    },
    {
        file: 'ui/src/components/Threads.svelte',
        symbols: ['filter'],
        reason: 'сбрасывает фильтр один раз, затем условие ложно',
    },
    {
        file: 'ui/src/App.svelte',
        symbols: ['autoRefreshNonce'],
        reason: 'nonce поднимается из ручного refresh, чтобы перезапустить отсчёт; сам эффект его не меняет',
    },
    {
        file: 'ui/src/components/VirtualList.svelte',
        symbols: ['scroller', 'scrollY'],
        reason: 'снимает измерение с DOM в rAF и пишет те же значения — сравнение не инвалидирует',
    },
    {
        file: 'ui/src/components/VirtualList.svelte',
        symbols: ['pinnedPages'],
        reason: 'pin() идёт после untrack-проверки includes, повторного изменения нет',
    },
];

const STATE_FACTORIES = new Set(['$state', '$state.raw']);
const SKIPPED_CALLBACKS = new Set([
    'then',
    'catch',
    'finally',
    'setTimeout',
    'setInterval',
    'queueMicrotask',
    'requestAnimationFrame',
    'addEventListener',
    'subscribe',
]);
const UNTRACKED_SCOPE = new Set(['untrack']);

function isStateCall(node: ts.Expression): boolean {
    return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && STATE_FACTORIES.has(node.expression.text);
}

function unwrap(expression: ts.Expression): ts.Expression {
    let current = expression;
    while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current)) {
        current = current.expression;
    }
    return current;
}

/** Текст <script> блоков с поправкой на смещение строк. */
function scriptOf(file: string, source: string): { code: string; lineOffset: number } {
    if (!file.endsWith('.svelte')) return { code: source, lineOffset: 0 };
    let code = '';
    let lineOffset = 0;
    const pattern = /<script[^>]*>([\s\S]*?)<\/script>/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
        if (!code) lineOffset = source.slice(0, match.index).split('\n').length - 1 + 1;
        code += `${match[1] ?? ''}\n`;
    }
    return { code, lineOffset };
}

export function analyzeSource(file: string, code: string, lineOffset = 0): EffectFinding[] {
    const sf = ts.createSourceFile(file, code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);

    /** $state: примитивы отслеживаются по имени, объекты — ещё и по свойству (app.review). */
    const stateVariables = new Set<string>();
    const stateObjects = new Set<string>();
    const functions = new Map<string, ts.FunctionLikeDeclaration>();
    const effects: { call: ts.CallExpression; callback: ts.Expression }[] = [];

    const collect = (node: ts.Node): void => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
            const initializer = node.initializer ? unwrap(node.initializer) : null;
            if (initializer && isStateCall(initializer)) {
                const call = initializer as ts.CallExpression;
                const typeArgument = call.typeArguments?.[0]?.getText(sf) ?? '';
                const primitive = /^(boolean|number|string)\b/.test(typeArgument);
                stateVariables.add(node.name.text);
                if (!primitive) stateObjects.add(node.name.text);
            }
            if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) {
                functions.set(node.name.text, initializer);
            }
        }
        if (ts.isFunctionDeclaration(node) && node.name) functions.set(node.name.text, node);
        if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            (node.expression.text === '$effect' || node.expression.text === '$effect.pre') &&
            node.arguments[0]
        ) {
            effects.push({ call: node, callback: node.arguments[0]! });
        }
        ts.forEachChild(node, collect);
    };
    collect(sf);

    function recordRead(node: ts.Node, out: Set<string>): void {
        let current: ts.Node = node;
        while (ts.isPropertyAccessExpression(current)) {
            if (ts.isIdentifier(current.expression) && stateObjects.has(current.expression.text)) {
                out.add(`${current.expression.text}.${current.name.text}`);
                return;
            }
            if (ts.isIdentifier(current.expression) && stateVariables.has(current.expression.text)) {
                out.add(current.expression.text);
                return;
            }
            current = current.expression;
        }
        if (ts.isIdentifier(node) && stateVariables.has(node.text)) out.add(node.text);
    }

    /** Синхронные чтения: до первого await, без untrack и без колбэков-продолжений. */
    function readSynchronously(body: ts.Node, out: Set<string>, seen = new Set<string>()): void {
        let stopped = false;
        const visit = (node: ts.Node): void => {
            if (stopped) return;
            if (ts.isAwaitExpression(node)) {
                stopped = true;
                return;
            }
            if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment) {
                // `x = …` не читает x; составное присваивание (x += 1) читает.
                visit(node.right);
                if (node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) visit(node.left);
                return;
            }
            if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
                if (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) return;
            }
            if (ts.isCallExpression(node)) {
                const callee = node.expression;
                const name = ts.isIdentifier(callee) ? callee.text : null;
                if (name && UNTRACKED_SCOPE.has(name)) return;
                if (name && SKIPPED_CALLBACKS.has(name)) return;
                if (ts.isPropertyAccessExpression(callee) && SKIPPED_CALLBACKS.has(callee.name.text)) return;
                if (name && functions.has(name) && !seen.has(name)) {
                    seen.add(name);
                    readSynchronously(functions.get(name)!, out, seen);
                    seen.delete(name);
                } else {
                    for (const argument of node.arguments) {
                        if (ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) readSynchronously(argument, out, seen);
                    }
                }
            }
            recordRead(node, out);
            ts.forEachChild(node, visit);
        };
        visit(body);
    }

    /** Записи: весь эффект и тела вызываемых локальных функций, включая продолжения. */
    function collectWrites(body: ts.Node, out: Set<string>, seen = new Set<string>()): void {
        const visit = (node: ts.Node): void => {
            if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment) {
                const target = node.left;
                if (ts.isIdentifier(target) && stateVariables.has(target.text)) out.add(target.text);
                if (ts.isPropertyAccessExpression(target) && ts.isIdentifier(target.expression)) {
                    if (stateObjects.has(target.expression.text)) out.add(`${target.expression.text}.${target.name.text}`);
                    else if (stateVariables.has(target.expression.text)) out.add(target.expression.text);
                }
            }
            if (
                (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
                (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) &&
                ts.isIdentifier(node.operand) &&
                stateVariables.has(node.operand.text)
            ) {
                out.add(node.operand.text);
            }
            if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && functions.has(node.expression.text)) {
                const name = node.expression.text;
                if (!seen.has(name)) {
                    seen.add(name);
                    collectWrites(functions.get(name)!, out, seen);
                    seen.delete(name);
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(body);
    }

    const findings: EffectFinding[] = [];
    for (const effect of effects) {
        const reads = new Set<string>();
        const writes = new Set<string>();
        readSynchronously(effect.callback, reads);
        collectWrites(effect.callback, writes);
        const overlap = [...reads].filter((name) => writes.has(name)).sort();
        if (!overlap.length) continue;
        findings.push({
            file,
            line: sf.getLineAndCharacterOfPosition(effect.call.getStart(sf)).line + 1 + lineOffset,
            reads: [...reads].sort(),
            writes: [...writes].sort(),
            overlap,
            body: effect.callback.getText(sf).replace(/\s+/g, ' ').slice(0, 180),
        });
    }
    return findings;
}

function svelteAndTsFiles(root: string): string[] {
    const out: string[] = [];
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.svelte') || entry.name.endsWith('.ts')) out.push(full);
        }
    };
    walk(root);
    return out.sort();
}

export function auditUi(repoRoot = process.cwd()): EffectFinding[] {
    const uiRoot = path.join(repoRoot, 'ui', 'src');
    return svelteAndTsFiles(uiRoot).flatMap((absolute) => {
        const file = path.relative(repoRoot, absolute).split(path.sep).join('/');
        const { code, lineOffset } = scriptOf(file, readFileSync(absolute, 'utf8'));
        return analyzeSource(file, code, lineOffset);
    });
}

/** Ключ совпадения с KNOWN_SAFE: файл и набор символов, без номера строки. */
export function findingKey(finding: EffectFinding): string {
    return `${finding.file}|${[...finding.overlap].sort().join('+')}`;
}

export function unreviewed(findings: EffectFinding[], known: KnownSafe[] = KNOWN_SAFE): EffectFinding[] {
    const knownKeys = new Set(known.map((entry) => `${entry.file}|${[...entry.symbols].sort().join('+')}`));
    return findings.filter((finding) => !knownKeys.has(findingKey(finding)));
}

function main(): void {
    const args = new Set(process.argv.slice(2));
    const findings = auditUi();
    const problems = unreviewed(findings);

    if (args.has('--json')) {
        process.stdout.write(`${JSON.stringify({ findings, known: KNOWN_SAFE, unreviewed: problems }, null, 2)}\n`);
        process.exit(args.has('--ci') && problems.length > 0 ? 1 : 0);
    }

    const knownKeys = new Set(KNOWN_SAFE.map((entry) => `${entry.file}|${[...entry.symbols].sort().join('+')}`));
    for (const finding of findings) {
        const reviewed = knownKeys.has(findingKey(finding));
        const reason = KNOWN_SAFE.find(
            (entry) => `${entry.file}|${[...entry.symbols].sort().join('+')}` === findingKey(finding),
        )?.reason;
        console.log(`${reviewed ? 'ok ' : 'NEW'} ${finding.file}:${finding.line}  ${finding.overlap.join(', ')}`);
        if (reviewed && reason) console.log(`      разобрано: ${reason}`);
        else console.log(`      тело: ${finding.body}`);
    }
    if (!findings.length) console.log('эффектов, читающих собственные записи, нет');
    console.log(`\nнайдено эффектов с пересечением: ${findings.length}, новых: ${problems.length}`);
    if (problems.length) {
        console.log('каждый новый случай нужно либо починить, либо разобрать и внести в KNOWN_SAFE с объяснением');
        process.exit(args.has('--ci') ? 1 : 0);
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
