import { describe, expect, it } from 'vitest';
import { MAX_SHARDS, cohesionGroups, partitionShards, shardPaths } from '../src/core/shard.js';

const file = (path: string, additions = 10, deletions = 0, status = 'modified') => ({ path, additions, deletions, status });
const paths = (buckets: { path: string }[][]): string[] => buckets.flat().map((item) => item.path).sort();
const size = (bucket: { additions: number }[]): number => bucket.reduce((sum, item) => sum + item.additions, 0);

describe('shard partition', () => {
    it('covers every file exactly once', () => {
        const files = [file('src/a.ts'), file('src/b.ts'), file('tests/a.test.ts'), file('docs/x.md')];
        const buckets = partitionShards(files, 3);
        expect(buckets).toHaveLength(3);
        expect(paths(buckets)).toEqual(files.map((item) => item.path).sort());
    });

    it('keeps a module in one shard when there is a choice', () => {
        const files = [file('src/core/a.ts', 30), file('src/core/b.ts', 30), file('src/ui/c.ts', 30)];
        const buckets = partitionShards(files, 2);
        const core = buckets.filter((bucket) => bucket.some((item) => item.path.startsWith('src/core/')));
        expect(core).toHaveLength(1);
        expect(core[0]!.map((item) => item.path)).toEqual(['src/core/a.ts', 'src/core/b.ts']);
    });

    it('keeps a test file with the shard of its subject', () => {
        const files = [file('src/core/diff.ts', 100), file('tests/diff.test.ts', 5), file('src/ui/a.ts', 60)];
        const buckets = partitionShards(files, 2);
        const diffShard = buckets.find((bucket) => bucket.some((item) => item.path === 'src/core/diff.ts'))!;
        expect(diffShard.map((item) => item.path)).toContain('tests/diff.test.ts');
    });

    it('balances groups by changed lines', () => {
        const files = [file('src/a/x.ts', 100), file('src/b/y.ts', 100), file('src/c/z.ts', 10), file('src/d/w.ts', 10)];
        const buckets = partitionShards(files, 2);
        expect(size(buckets[0]!)).toBe(110);
        expect(size(buckets[1]!)).toBe(110);
    });

    it('does not split a single large module to fake balance', () => {
        const files = [file('src/big/a.ts', 900), file('src/big/b.ts', 100), file('src/x/c.ts', 10)];
        const buckets = partitionShards(files, 2);
        const big = buckets.filter((bucket) => bucket.some((item) => item.path.startsWith('src/big/')));
        expect(big).toHaveLength(1);
        expect(big[0]).toHaveLength(2);
        expect(buckets.flat()).toHaveLength(3);
    });

    it('splits a module only when there are fewer groups than shards', () => {
        const files = [file('src/a.ts', 10), file('src/b.ts', 5)];
        const buckets = partitionShards(files, 2);
        expect(buckets.map((bucket) => bucket.length)).toEqual([1, 1]);
    });

    it('never allocates more shards than files and caps the request', () => {
        const single = partitionShards([file('src/only.ts', 10)], 3);
        expect(single).toHaveLength(1);
        expect(single[0]).toHaveLength(1);
        const many = Array.from({ length: 5 }, (_, index) => file(`src/f${index}.ts`, 1));
        expect(partitionShards(many, 1_000_000_000)).toHaveLength(5);
        expect(partitionShards(many, MAX_SHARDS * 10)).toHaveLength(5);
    });

    it('is deterministic and keeps diff order inside a shard', () => {
        const files = [file('src/a.ts', 10), file('src/b.ts', 5), file('src/c.ts', 3), file('src/d.ts', 1)];
        const first = partitionShards(files, 2);
        const second = partitionShards(files, 2);
        expect(JSON.stringify(first)).toBe(JSON.stringify(second));
        for (const bucket of first) {
            const order = bucket.map((item) => files.findIndex((entry) => entry.path === item.path));
            expect(order).toEqual([...order].sort((left, right) => left - right));
        }
    });

    it('groups a test with its subject directory', () => {
        const groups = cohesionGroups([file('src/core/diff.ts', 100), file('tests/diff.test.ts', 5), file('src/core/other.ts', 10)]);
        expect(groups).toHaveLength(1);
        expect(groups[0]!.files.map((item) => item.path).sort()).toEqual(['src/core/diff.ts', 'src/core/other.ts', 'tests/diff.test.ts']);
    });

    it('does not depend on the process locale for non-ASCII paths', () => {
        const files = [file('src/яблоко/a.ts', 10), file('src/ёж/b.ts', 10), file('src/zebra/c.ts', 10)];
        const buckets = partitionShards(files, 2);
        expect(JSON.stringify(partitionShards(files, 2))).toBe(JSON.stringify(buckets));
        expect(paths(buckets)).toEqual(files.map((item) => item.path).sort());
    });

    it('exposes the paths of a 1-based shard', () => {
        const files = [file('src/core/a.ts', 30), file('src/ui/b.ts', 30)];
        const pathsOfShard = shardPaths(files, 1, 2);
        expect(pathsOfShard.size).toBe(1);
        expect(shardPaths(files, 1, 1)).toEqual(new Set(['src/core/a.ts', 'src/ui/b.ts']));
    });
});
