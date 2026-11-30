import { describe, expect, it } from 'vitest';
import { analyzeSource, auditUi, findingKey, KNOWN_SAFE, unreviewed } from '../scripts/audit-effects.js';

function analyze(code: string) {
    return analyzeSource('ui/src/components/Fixture.svelte', code);
}

describe('effects audit', () => {
    it('finds an effect that reads the loading flag its helper writes', () => {
        const findings = analyze(`
            let loading = $state(false);
            async function load(id: string): Promise<void> {
                if (loading) return;
                loading = true;
                await fetch('/api/state?review=' + id);
                loading = false;
            }
            $effect(() => {
                const id = review.id;
                void load(id);
            });
        `);
        expect(findings).toHaveLength(1);
        expect(findings[0]!.overlap).toEqual(['loading']);
    });

    it('ignores effects that only write state', () => {
        const findings = analyze(`
            let error = $state('');
            let data = $state(null);
            $effect(() => {
                const id = review.id;
                error = '';
                void getAnalytics(id).then((result) => { data = result; });
            });
        `);
        expect(findings).toEqual([]);
    });

    it('does not count untracked reads', () => {
        const findings = analyze(`
            let pinned = $state([]);
            $effect(() => {
                const key = focusKey;
                untrack(() => {
                    if (!pinned.includes(key)) pinned = [...pinned, key];
                });
            });
        `);
        expect(findings).toEqual([]);
    });

    it('does not count reads after an await', () => {
        const findings = analyze(`
            let loading = $state(false);
            async function load(): Promise<void> {
                await fetch('/api/health');
                loading = true;
                const current = loading;
                void current;
            }
            $effect(() => { void load(); });
        `);
        expect(findings).toEqual([]);
    });

    it('does not count reads inside event listeners or timers', () => {
        const findings = analyze(`
            let page = $state(0);
            $effect(() => {
                const node = root;
                if (!node) return;
                node.addEventListener('scroll', () => { page = page + 1; });
                setInterval(() => { page = page + 1; }, 1000);
            });
        `);
        expect(findings).toEqual([]);
    });

    it('flags a direct self-loop', () => {
        const findings = analyze(`
            let page = $state(0);
            $effect(() => {
                if (page > 10) page = 0;
            });
        `);
        expect(findings).toHaveLength(1);
        expect(findings[0]!.overlap).toEqual(['page']);
    });

    it('keys a finding by file and symbols, not by line', () => {
        const [finding] = analyze(`
            let page = $state(0);
            $effect(() => { if (page > 10) page = 0; });
        `);
        expect(findingKey(finding!)).toBe('ui/src/components/Fixture.svelte|page');
    });

    it('keeps the repository free of unreviewed self-invalidating effects', () => {
        expect(unreviewed(auditUi())).toEqual([]);
        expect(KNOWN_SAFE.length).toBeGreaterThan(0);
    });
});
