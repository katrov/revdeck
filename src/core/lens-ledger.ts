import { isTestsLedgerLine, splitTestsLedger } from './tests-ledger.js';
import type { ReviewPlanTask } from './review-plan.js';

/**
 * Реестр линз в coverage: по одной строке на (роль, шард), чтобы «все линзы
 * прошли» было доказуемо, а не обещано в прозе. Формат:
 * `lens: <role> — <full|i/N> — <что сделано/не сделано>`.
 */
export const LENS_LEDGER_PREFIX = 'lens:';

export function isLensLedgerLine(line: string): boolean {
    return line.trim().toLowerCase().startsWith(LENS_LEDGER_PREFIX);
}

/** Делит coverage на общий отчёт, реестр тестов и реестр линз. */
export function splitCoverage(lines: readonly string[] | undefined): { coverage: string[]; tests: string[]; lens: string[] } {
    const { coverage, tests } = splitTestsLedger(lines);
    const rest: string[] = [];
    const lens: string[] = [];
    for (const line of coverage) (isLensLedgerLine(line) ? lens : rest).push(line);
    return { coverage: rest, tests, lens };
}

/** Разбирает `lens: <role> — <full|i/N>` на роль и номер шарда (0 = full). */
export function parseLensLedger(line: string): { role: string; shard: number } | null {
    const text = line.trim();
    if (!text.toLowerCase().startsWith(LENS_LEDGER_PREFIX)) return null;
    const rest = text.slice(LENS_LEDGER_PREFIX.length).trim();
    const parts = rest.split('—').map((part) => part.trim());
    const role = (parts[0] ?? '').split(/[\s/]+/)[0] ?? '';
    if (!role) return null;
    const token = (parts[1] ?? '').toLowerCase();
    if (token === 'full') return { role, shard: 0 };
    const match = token.match(/^(\d+)/);
    if (match) return { role, shard: Number(match[1]) };
    return null;
}

/** Задачи плана, у которых в coverage нет строки `lens:`. */
export function lensLedgerMissing(lines: readonly string[] | undefined, tasks: readonly ReviewPlanTask[]): ReviewPlanTask[] {
    const seen = new Set<string>();
    for (const line of lines ?? []) {
        const parsed = parseLensLedger(line);
        if (parsed) seen.add(`${parsed.role.toLowerCase()}:${parsed.shard}`);
    }
    return tasks.filter((task) => !seen.has(`${task.role.toLowerCase()}:${task.shard}`));
}
