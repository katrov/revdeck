import { describe, expect, it } from 'vitest';
import { isLensLedgerLine, lensLedgerMissing, parseLensLedger, splitCoverage } from '../src/core/lens-ledger.js';

describe('lens ledger', () => {
    it('splits coverage into what was checked, tests and lenses', () => {
        const { coverage, tests, lens } = splitCoverage([
            'src/a.ts reviewed',
            'tests: b — covered — a.test.ts:3 — ok',
            'lens: correctness — 1/2 — checked',
            'lens: design — full — alternatives',
        ]);
        expect(coverage).toEqual(['src/a.ts reviewed']);
        expect(tests).toHaveLength(1);
        expect(lens).toHaveLength(2);
        expect(splitCoverage(undefined)).toEqual({ coverage: [], tests: [], lens: [] });
    });

    it('parses role and shard tokens', () => {
        expect(parseLensLedger('lens: correctness — 1/2 — ok')).toEqual({ role: 'correctness', shard: 1 });
        expect(parseLensLedger('lens: design — full — ok')).toEqual({ role: 'design', shard: 0 });
        expect(parseLensLedger('  Lens: tests — 2/2')).toEqual({ role: 'tests', shard: 2 });
        expect(parseLensLedger('src/a.ts — reviewed')).toBeNull();
    });

    it('reports plan tasks without a lens line', () => {
        const tasks = [
            { role: 'correctness', shard: 1 },
            { role: 'correctness', shard: 2 },
            { role: 'design', shard: 0 },
        ];
        const lines = ['lens: correctness — 1/2 — ok'];
        expect(lensLedgerMissing(lines, tasks)).toEqual([
            { role: 'correctness', shard: 2 },
            { role: 'design', shard: 0 },
        ]);
    });

    it('recognises a lens line only at the start of the line', () => {
        expect(isLensLedgerLine('lens: x — 1/2')).toBe(true);
        expect(isLensLedgerLine('  Lens: x — full')).toBe(true);
        expect(isLensLedgerLine('the lens: is not a ledger')).toBe(false);
    });
});
