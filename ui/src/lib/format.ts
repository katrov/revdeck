import type { SnippetLine } from './types';

export function truncate(value: string, max = 200): string {
    const text = value.replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function lineClass(kind: SnippetLine['kind']): string {
    return kind === '+' ? 'add' : kind === '-' ? 'del' : '';
}

export function levelLabel(level: string): string {
    return level;
}

/** Убирает markdown-разметку для однострочных превью. */
export function plainText(value: string): string {
    return value
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^>\s?/gm, '');
}

/** Реестры тестов (`tests:`) и линз (`lens:`) в coverage показываются отдельными блоками. */
export function splitCoverage(lines: string[] | undefined): { coverage: string[]; tests: string[]; lens: string[] } {
    const coverage: string[] = [];
    const tests: string[] = [];
    const lens: string[] = [];
    for (const line of lines ?? []) {
        if (/^\s*tests:/i.test(line)) tests.push(line);
        else if (/^\s*lens:/i.test(line)) lens.push(line);
        else coverage.push(line);
    }
    return { coverage, tests, lens };
}
