import { classifyFile } from './glob.js';
import type { DiffFile } from './types.js';

/**
 * Реестр тестов в выжимке: одна строка на изменённое поведение или тест.
 * Формат: `tests: <сценарий> — covered|partial|missing — <file:line> — <заметка>`.
 */
export const TESTS_LEDGER_PREFIX = 'tests:';

export function isTestsLedgerLine(line: string): boolean {
    return line.trim().toLowerCase().startsWith(TESTS_LEDGER_PREFIX);
}

/** Делит coverage на общий отчёт «что проверено» и реестр тестов. */
export function splitTestsLedger(lines: readonly string[] | undefined): { coverage: string[]; tests: string[] } {
    const coverage: string[] = [];
    const tests: string[] = [];
    for (const line of lines ?? []) (isTestsLedgerLine(line) ? tests : coverage).push(line);
    return { coverage, tests };
}

/**
 * Diff добавляет или меняет тесты — значит ревью обязано сказать, какие сценарии
 * они покрывают. Удалённый тест сам по себе реестра не требует: там важнее, что
 * осталось без защиты, и это ловит §8 Criteria.md.
 */
export function needsTestsLedger(files: readonly DiffFile[]): boolean {
    return files.some((file) => file.status !== 'deleted' && classifyFile(file.path) === 'test');
}
