import { describe, expect, it } from 'vitest';
import { contextPayload, renderContext, type RulesPayload } from '../src/context.js';
import type { ReviewView } from '../src/daemon/view.js';

const review = {
    id: 'gitlab:gitlab.example.com/group/proj!7',
    info: {
        ref: { platform: 'gitlab', host: 'gitlab.example.com', project: 'group/proj', number: 7 },
        title: 'Test review',
        description: '',
        author: 'author',
        authorName: 'Author',
        state: 'opened',
        draft: false,
        sourceBranch: 'feature',
        targetBranch: 'main',
        webUrl: 'https://gitlab.example.com/group/proj/-/merge_requests/7',
        commit: { base: '', start: '', head: '' },
        updatedAt: '',
        stats: { files: 2, additions: 1, deletions: 0 },
    },
    files: [
        { path: 'src/a.ts', oldPath: 'src/a.ts', status: 'modified', binary: false, additions: 1, deletions: 0 },
        { path: 'src/b.ts', oldPath: 'src/b.ts', status: 'modified', binary: false, additions: 0, deletions: 0 },
    ],
    threads: [],
    findings: [],
    drafts: [],
    notes: [],
    summary: null,
    decisions: {},
    user: null,
    syncedAt: '',
    errors: [],
    stats: { files: 2, additions: 1, deletions: 0 },
    stale: false,
} as unknown as ReviewView;

const rules: RulesPayload = {
    markdown: '## Project rules\n\nRule text.',
    configPath: null,
    warnings: [],
    checks: [],
    language: 'en',
    agents: 2,
    roles: [
        { id: 'correctness', title: 'Correctness', description: 'logic', criteria: ['6', '10'], scope: 'shard', instructions: '' },
        { id: 'architecture', title: 'Architecture', description: 'layers', criteria: ['3', '4'], scope: 'full', instructions: '' },
    ],
};

describe('multi-agent context', () => {
    it('tells the lead to fan out', () => {
        const text = renderContext(review, rules);
        expect(text).toContain('Multi-agent review');
        expect(text).toContain('You are the lead agent');
        expect(text).toContain('shard i/N');
    });

    it('renders a role and only the assigned shard files', () => {
        const text = renderContext(review, rules, { role: 'correctness', shard: { index: 1, count: 2 } });
        expect(text).toContain('Role: Correctness');
        expect(text).toContain('Shard: 1/2');
        expect(text).toContain('- src/a.ts');
        expect(text).not.toContain('- src/b.ts');
        expect(text).toContain('Outside this shard (no diff): `src/b.ts`');
        expect(text).toContain('Do not call revdeck_draft_findings');
        expect(text).toContain('§6, §10');
    });

    it('marks every changed file with its class and bounds lock/generated reads', () => {
        const withFiles = {
            ...review,
            files: [
                ...review.files,
                { path: 'package-lock.json', oldPath: 'package-lock.json', status: 'modified', binary: false, additions: 4, deletions: 4 },
                { path: 'docs/Architecture.md', oldPath: 'docs/Architecture.md', status: 'modified', binary: false, additions: 2, deletions: 0 },
                { path: 'ui/logo.png', oldPath: 'ui/logo.png', status: 'modified', binary: true, additions: 0, deletions: 0 },
            ],
        } as unknown as ReviewView;
        const text = renderContext(withFiles, rules);
        expect(text).toContain('- src/a.ts (modified, +1 −0) [app]');
        expect(text).toContain('- package-lock.json (modified, +4 −4) [lock]');
        expect(text).toContain('- docs/Architecture.md (modified, +2 −0) [docs]');
        expect(text).toContain('- ui/logo.png (modified, +0 −0) [other, binary]');
        expect(text).toContain('are read through changed lines only');
        expect(text).toContain('opened in full only when the hunk needs the surrounding contract');
    });

    it('names the shard axes: cross-cut for the lead, contract flags for a shard', () => {
        const big = {
            ...review,
            files: Array.from({ length: 45 }, (_, index) => ({
                path: `src/f${index}.ts`,
                oldPath: `src/f${index}.ts`,
                status: 'modified',
                binary: false,
                additions: 1,
                deletions: 0,
            })),
            stats: { files: 45, additions: 45, deletions: 0 },
        } as unknown as ReviewView;
        const lead = renderContext(big, rules);
        expect(lead).toContain('cross-cut');
        expect(lead).toContain('lens ledger');
        expect(lead).toContain('lens: <role> — <full|i/N>');
        const worker = renderContext(review, rules, { role: 'correctness', shard: { index: 1, count: 2 } });
        expect(worker).toContain('You only see the files of your shard');
        expect(worker).toContain('outside your shard');
    });

    it('renders an ad-hoc verifier role that is not in the plan', () => {
        const text = renderContext(review, rules, { role: 'verifier' });
        expect(text).toContain('Role: Verifier');
        expect(text).toContain('confirmed | refuted | needs-evidence');
        expect(text).toContain('§7, §12');
    });

    it('renders the plan grid and the whole-diff design lens', () => {
        const big = {
            ...review,
            files: Array.from({ length: 45 }, (_, index) => ({
                path: `src/f${index}.ts`,
                oldPath: `src/f${index}.ts`,
                status: 'modified',
                binary: false,
                additions: 1,
                deletions: 0,
            })),
            stats: { files: 45, additions: 45, deletions: 0 },
        } as unknown as ReviewView;
        const lead = renderContext(big, rules);
        expect(lead).toContain('Plan:');
        expect(lead).toContain('tasks');
        expect(lead).toContain('batch');
        const design = renderContext(review, rules, { role: 'design' });
        expect(design).toContain('Role: Alternatives and design');
        expect(design).toContain('section 11');
        expect(design).toContain('without a shard');
    });

    it('renders the tests role protocol and the ledger as its own block', () => {
        const withSummary = {
            ...review,
            summary: {
                title: 'Add b',
                scope: '',
                summary: 'Adds b.',
                changes: [],
                focus: [],
                coverage: ['src/a.ts reviewed', 'tests: adds b — covered — src/a.test.ts:3 — ok'],
                assessment: 'Альтернатива — вынести в util; выбранный вариант проще.',
                unknowns: [],
            },
        } as unknown as ReviewView;
        const worker = renderContext(withSummary, rules, { role: 'tests' });
        expect(worker).toContain('Role: Tests');
        expect(worker).toContain('covered|partial|missing');
        expect(worker).toContain('Tests and scenarios:');
        expect(worker).toContain('src/a.test.ts:3');
        expect(worker).toContain('Solution assessment');
        expect(worker).toContain('вынести в util');
    });

    it('warns when the assigned shard has no files', () => {
        const text = renderContext(review, rules, { role: 'correctness', shard: { index: 3, count: 3 } });
        expect(text).toContain('Shard 3/3 has no files');
    });

    it('shows check runs as evidence and flags a stale run', () => {
        const head = 'b'.repeat(40);
        const withHead = { ...review, info: { ...review.info, commit: { base: '', start: '', head } } } as ReviewView;
        const payload = {
            ...rules,
            checks: [{ id: 'tsc', name: 'tsc', argv: ['npx', 'tsc', '--noEmit'], consent: false, matched: true }],
            runs: [
                {
                    reviewId: review.id,
                    checkId: 'tsc',
                    name: 'tsc',
                    argv: ['npx', 'tsc', '--noEmit'],
                    status: 'failed' as const,
                    exitCode: 2,
                    output: 'error TS1005: expected ;',
                    commitSha: 'a'.repeat(40),
                    startedAt: '2026-01-01T00:00:00Z',
                    durationMs: 1200,
                },
            ],
        };
        const text = renderContext(withHead, payload);
        expect(text).toContain('Last check runs:');
        expect(text).toContain('tsc: failed (exit 2)');
        expect(text).toContain('error TS1005');
        expect(text).toContain('commit aaaaaaaaaaaa');
        expect(text).toContain('A run on an older commit');
    });

    it('says explicitly when checks were never run', () => {
        const payload = {
            ...rules,
            checks: [{ id: 'tsc', name: 'tsc', argv: ['npx', 'tsc'], consent: false, matched: true }],
        };
        const text = renderContext(review, payload);
        expect(text).toContain('No check runs yet');
        expect(text).toContain('`coverage` cannot rely on checks');
    });

    it('does not mark a run stale when the commit is unknown', () => {
        const payload = {
            ...rules,
            checks: [{ id: 'tsc', name: 'tsc', argv: ['npx', 'tsc'], consent: false, matched: true }],
            runs: [
                {
                    reviewId: review.id,
                    checkId: 'tsc',
                    name: 'tsc',
                    argv: ['npx', 'tsc'],
                    status: 'passed' as const,
                    exitCode: 0,
                    output: '',
                    commitSha: '',
                    startedAt: '2026-01-01T00:00:00Z',
                    durationMs: 10,
                },
            ],
        };
        const text = renderContext(review, payload);
        expect(text).toContain('commit not recorded');
        expect(text).not.toContain('A run on an older commit');
    });

    it('shows recorded runs even after the check was removed from the config', () => {
        const payload = {
            ...rules,
            checks: [],
            runs: [
                {
                    reviewId: review.id,
                    checkId: 'removed',
                    name: 'removed',
                    argv: ['true'],
                    status: 'passed' as const,
                    exitCode: 0,
                    output: '',
                    commitSha: '',
                    startedAt: '2026-01-01T00:00:00Z',
                    durationMs: 10,
                },
            ],
        };
        expect(renderContext(review, payload)).toContain('Last check runs:');
    });

    it('scopes the structured payload by shard like the text context', () => {
        const first = contextPayload(review, rules, 'review', { shard: { index: 1, count: 2 } }) as {
            review: { files: { path: string }[] };
        };
        const second = contextPayload(review, rules, 'review', { shard: { index: 2, count: 2 } }) as {
            review: { files: { path: string }[] };
        };
        expect([...first.review.files, ...second.review.files].map((file) => file.path).sort()).toEqual(['src/a.ts', 'src/b.ts']);
        expect(first.review.files).toHaveLength(1);
        expect(second.review.files).toHaveLength(1);
    });
});

describe('review scenario context', () => {
    it('puts the explicit review procedure at the top', () => {
        const text = renderContext(review, rules, { scenario: 'review' });
        expect(text).toContain("Scenario: reviewing someone else's MR");
        expect(text).toContain('Procedure: `Review.md`');
        expect(contextPayload(review, rules, 'review')).toMatchObject({
            scenario: 'review',
            suggestedScenario: null,
        });
    });

    it('puts the explicit feedback procedure at the top', () => {
        const text = renderContext(review, rules, { scenario: 'feedback' });
        expect(text).toContain('Scenario: feedback on your own MR');
        expect(text).toContain('Procedure: `Feedback.md`');
        expect(contextPayload(review, rules, 'feedback')).toMatchObject({
            scenario: 'feedback',
            suggestedScenario: null,
        });
    });

    it('keeps the target branch and merge state visible', () => {
        const withMerge = {
            ...review,
            info: {
                ...review.info,
                merge: {
                    state: 'conflict',
                    targetBranch: 'main',
                    detail: 'conflict · cannot_be_merged',
                    checkedAt: '2026-01-01T00:00:00Z',
                    baseSha: 'a'.repeat(40),
                    headSha: 'b'.repeat(40),
                },
            },
        } as ReviewView;
        const text = renderContext(withMerge, rules);
        expect(text).toContain('Branch and comparison base');
        expect(text).toContain('Merges into: `main`');
        expect(text).toContain('Merge status: conflict');
        expect(text).toContain('Conflict with target');
        expect(contextPayload(withMerge, rules)).toMatchObject({ merge: { state: 'conflict', targetBranch: 'main' } });
    });

    it('does not require merge status for a local diff without a target', () => {
        const local = { ...review, info: { ...review.info, targetBranch: '' } } as ReviewView;
        const text = renderContext(local, rules);
        expect(text).toContain('not applicable (local diff)');
        expect(text).not.toContain('No merge status was reported');
    });

    it('shows the review mode and risk reasons', () => {
        const risky = {
            ...review,
            risk: { level: 'high', mode: 'full', files: 2, changedLines: 2000, reasons: ['security-sensitive:src/auth.ts'] },
        } as unknown as ReviewView;
        const text = renderContext(risky, rules);
        expect(text).toContain('Review mode: full');
        expect(text).toContain('security-sensitive:src/auth.ts');
    });

    it('includes review-level questions and agent replies', () => {
        const withMessages = {
            ...review,
            agentMessages: [
                { id: 'm1', role: 'human', text: 'Explain the task', createdAt: '2026-01-01T00:00:00Z' },
                { id: 'm2', role: 'agent', text: 'It adds b', createdAt: '2026-01-01T00:01:00Z' },
            ],
        } as unknown as ReviewView;
        const text = renderContext(withMessages, rules);
        expect(text).toContain('Messages to the agent (2)');
        expect(text).toContain('Explain the task');
        expect(text).toContain('It adds b');
    });

    it('marks the current user own MR and suggests feedback', () => {
        const own = { ...review, user: { username: 'author', name: 'Author' } } as ReviewView;
        const text = renderContext(own, rules);
        expect(text).toContain('author · your MR');
        expect(contextPayload(own, rules)).toMatchObject({ scenario: null, suggestedScenario: 'feedback' });
    });

    it('suggests review for someone else MR', () => {
        const foreign = { ...review, user: { username: 'reviewer', name: 'Reviewer' } } as ReviewView;
        const text = renderContext(foreign, rules);
        expect(text).toContain("someone else's MR");
        expect(contextPayload(foreign, rules)).toMatchObject({ suggestedScenario: 'review' });
    });
});
