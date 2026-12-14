import { describe, expect, it } from 'vitest';
import { setLocale } from '../src/core/locale.js';
import { documentHash, renderEvidenceMarkdown, type EvidencePayload } from '../src/core/evidence.js';

setLocale('en');

const payload = (): EvidencePayload => ({
    version: 1,
    generatedAt: '2026-11-28T00:00:00Z',
    review: {
        id: 'gitlab:host/group/proj!7',
        platform: 'gitlab',
        host: 'host',
        project: 'group/proj',
        number: 7,
        title: 'Add b',
        author: 'author',
        state: 'opened',
        webUrl: 'https://host/group/proj/-/merge_requests/7',
        sourceBranch: 'feature',
        targetBranch: 'main',
        baseSha: 'a'.repeat(40),
        headSha: 'b'.repeat(40),
        mergeState: 'clean',
        syncedAt: '2026-11-28T00:00:00Z',
    },
    summary: {
        title: 'Add b',
        scope: 'main...feature',
        summary: 'Adds b.',
        changes: ['src/app.ts'],
        focus: [],
        coverage: ['src/app.ts reviewed'],
        unknowns: ['tests not run'],
    },
    rules: {
        configPath: '.revdeck.yml',
        documents: [{ path: 'docs/Styleguide.md', sections: ['Нейминг'], bytes: 120, hash: documentHash('Правило нейминга.'), truncated: false }],
        warnings: ['docs/x.md not mapped'],
    },
    checks: {
        planned: [{ id: 'tsc', name: 'tsc', argv: ['npx', 'tsc'], matched: true, consent: false }],
        runs: [
            {
                reviewId: 'gitlab:host/group/proj!7',
                checkId: 'tsc',
                name: 'tsc',
                argv: ['npx', 'tsc'],
                status: 'failed',
                exitCode: 2,
                output: 'error TS1005',
                commitSha: 'a'.repeat(40),
                startedAt: '2026-11-28T00:00:00Z',
                durationMs: 1200,
            },
        ],
    },
    findings: [
        { id: 'f1', level: 'blocker', file: 'src/app.ts', line: 2, title: 'b is unused', rule: 'docs/Styleguide.md#Нейминг', status: 'published', decision: 'accept', note: '' },
    ],
    decisions: { accepted: 1, rejected: 0, discussed: 0, pending: 0 },
    publish: { findings: 1, notes: 0, replies: 0 },
    timeline: [{ at: '2026-11-28T00:00:00Z', actor: 'human', type: 'publish.committed' }],
    limitations: ['The agent model, harness and skill version are not recorded in v1.', 'Timeline is limited to the last 200 events.'],
});

describe('review evidence', () => {
    it('renders rules, checks, findings and decisions', () => {
        const text = renderEvidenceMarkdown(payload());
        expect(text).toContain('# Review evidence group/proj#7: Add b');
        expect(text).toContain('Coverage:');
        expect(text).toContain('src/app.ts reviewed');
        expect(text).toContain('tests not run');
        expect(text).toContain('docs/Styleguide.md');
        expect(text).toContain(documentHash('Правило нейминга.'));
        expect(text).toContain('failed (exit 2)');
        expect(text).toContain('commit aaaaaaaaaaaa');
        expect(text).toContain('blocker');
        expect(text).toContain('accepted: 1');
        expect(text).toContain('publish.committed');
        expect(text).toContain('model, harness');
    });

    it('renders the tests ledger as its own block', () => {
        const base = payload();
        const withTests = {
            ...base,
            summary: {
                ...base.summary!,
                assessment: 'The chosen option is simpler, but couples the layers.',
                coverage: ['src/app.ts reviewed', 'tests: adds b — covered — src/app.test.ts:3 — assertion on the value'],
            },
        };
        const text = renderEvidenceMarkdown(withTests);
        expect(text).toContain('Tests and scenarios:');
        expect(text).toContain('src/app.test.ts:3');
        expect(text).toContain('Coverage:');
        expect(text).toContain('Solution assessment');
        expect(text).toContain('couples the layers');
    });

    it('states explicitly when checks were never run', () => {
        const empty = { ...payload(), checks: { planned: [], runs: [] } };
        const text = renderEvidenceMarkdown(empty);
        expect(text).toContain('No checks are configured.');
        expect(text).toContain('No check runs recorded');
    });

    it('warns when no rule document was selected', () => {
        const empty = { ...payload(), rules: { configPath: null, documents: [], warnings: [] } };
        expect(renderEvidenceMarkdown(empty)).toContain('No rule document was selected');
    });

    it('hashes excerpts deterministically', () => {
        expect(documentHash('abc')).toBe(documentHash('abc'));
        expect(documentHash('abc')).not.toBe(documentHash('abd'));
        expect(documentHash('abc')).toMatch(/^[0-9a-f]{16}$/);
    });
});
