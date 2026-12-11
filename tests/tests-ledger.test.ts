import { describe, expect, it } from 'vitest';
import { isTestsLedgerLine, needsTestsLedger, splitTestsLedger } from '../src/core/tests-ledger.js';
import type { DiffFile, FileStatus } from '../src/core/types.js';

const file = (path: string, status: FileStatus = 'modified'): DiffFile => ({ path, oldPath: path, status, binary: false, hunks: [] });

describe('tests ledger', () => {
    it('recognises a ledger line only when it starts the line', () => {
        expect(isTestsLedgerLine('tests: sizes — covered — list.spec.ts:3 — ok')).toBe(true);
        expect(isTestsLedgerLine('  Tests: sizes — covered')).toBe(true);
        expect(isTestsLedgerLine('src/a.ts — reviewed')).toBe(false);
        expect(isTestsLedgerLine('the tests: are not a ledger')).toBe(false);
    });

    it('splits coverage into what was checked and the tests ledger', () => {
        const checked = splitTestsLedger([
            'src/a.ts reviewed',
            'tests: sizes — partial — list.spec.ts:3 — no error case',
            'tests: not checked — no runner',
        ]);
        expect(checked.coverage).toEqual(['src/a.ts reviewed']);
        expect(checked.tests).toHaveLength(2);
        expect(splitTestsLedger(undefined)).toEqual({ coverage: [], tests: [] });
    });

    it('requires a ledger when the diff adds or changes tests', () => {
        expect(needsTestsLedger([file('src/app.ts')])).toBe(false);
        expect(needsTestsLedger([file('src/app.test.ts', 'added')])).toBe(true);
        expect(needsTestsLedger([file('tests/api.test.ts')])).toBe(true);
        expect(needsTestsLedger([file('src/app.spec.tsx')])).toBe(true);
        // Удалённый тест реестра не требует: важнее, какой сценарий остался без защиты (§8).
        expect(needsTestsLedger([file('src/app.test.ts', 'deleted')])).toBe(false);
    });
});
