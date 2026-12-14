import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from '../src/core/exec.js';
import { localBase } from '../src/core/git.js';
import { renderLocalReport } from '../src/core/report-md.js';
import { setLocale } from '../src/core/locale.js';
import { ReviewService } from '../src/daemon/service.js';
import { Store } from '../src/daemon/store.js';

setLocale('en');

/** Ветка feat/pagination с двумя коммитами поверх main и фейковым origin. */
async function repo(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), 'revdeck-local-'));
    const git = (...args: string[]): Promise<{ stdout: string }> => run('git', args, { cwd: root, timeoutMs: 20_000 });
    await git('init', '-q', '-b', 'main');
    await git('config', 'user.email', 'dev@example.com');
    await git('config', 'user.name', 'Dev');
    await git('config', 'commit.gpgsign', 'false');
    await git('remote', 'add', 'origin', 'https://github.com/example/demo.git');
    await writeFile(path.join(root, 'app.ts'), 'export const a = 1;\n');
    await git('add', '.');
    await git('commit', '-q', '-m', 'base');
    await git('checkout', '-q', '-b', 'feat/pagination');
    await writeFile(path.join(root, 'app.ts'), 'export const a = 1;\nexport const b = 2;\n');
    await writeFile(path.join(root, 'list.ts'), 'export const items: number[] = [];\n');
    await git('add', '.');
    await git('commit', '-q', '-m', 'feat: pagination');
    return root;
}

const cleanup: ReviewService[] = [];

function service(root: string): ReviewService {
    const value = new ReviewService({ store: new Store(':memory:') });
    cleanup.push(value);
    return value;
}

afterEach(() => {
    while (cleanup.length) cleanup.pop()!.close();
});

describe('localBase', () => {
    it('uses the default branch as base and the branch merge-base as the snapshot start', async () => {
        const root = await repo();
        const resolved = await localBase(root);
        expect(resolved.base).toBe('main');
        expect(resolved.branch).toBe('feat/pagination');
        expect(resolved.detached).toBe(false);
        expect(resolved.baseSha).not.toBe(resolved.headSha);
        expect(resolved.warnings.join(' ')).toContain('origin/main');
    });

    it('accepts an explicit base and rejects a missing one', async () => {
        const root = await repo();
        expect((await localBase(root, 'main')).base).toBe('main');
        await expect(localBase(root, 'release/2.0')).rejects.toThrow(/does not exist/);
    });

    it('reports uncommitted changes without putting them into the snapshot', async () => {
        const root = await repo();
        await writeFile(path.join(root, 'app.ts'), 'export const a = 1;\nexport const b = 3;\n');
        const resolved = await localBase(root);
        expect(resolved.dirty).toBe(1);
    });
});

describe('local review', () => {
    it('builds an in-memory snapshot with a synthetic ref and no platform calls', async () => {
        const root = await repo();
        const svc = service(root);
        const review = await svc.openLocal(root);
        expect(review.id).toMatch(/^local-[0-9a-f]{16}$/);
        expect(review.info.local?.branch).toBe('feat/pagination');
        expect(review.info.local?.base).toBe('main');
        expect(review.info.ref.number).toBe(0);
        expect(review.info.webUrl).toBe('');
        expect(review.info.state).toBe('local');
        expect(review.diff.map((file) => file.path).sort()).toEqual(['app.ts', 'list.ts']);
        expect(review.info.stats.files).toBe(2);
        expect(review.threads).toEqual([]);
        // origin/main отсутствует в клоне: предупреждение должно быть видно, а не проглочено.
        expect(review.errors.join(' ')).toContain('origin/main');
    });

    it('keeps findings and the summary on refresh and renders them into markdown', async () => {
        const root = await repo();
        const svc = service(root);
        const opened = await svc.openLocal(root);
        const findings = svc.setFindings(
            opened.id,
            [
                {
                    level: 'major',
                    file: 'app.ts',
                    line: 2,
                    title: 'b is unused',
                    body: 'The added export is never imported.',
                },
            ],
            'agent',
        );
        expect(findings).toHaveLength(1);
        const summary = svc.setSummary(
            opened.id,
            {
                title: 'Pagination',
                scope: 'main...feat/pagination · 2 files',
                summary: 'Adds a b export and an empty list.',
                assessment: 'An alternative was a paged list; the simpler export is fine for now.',
                changes: ['app.ts: new export'],
                coverage: ['read the diff', 'tests: pagination — covered — list.ts:3 — size and empty list'],
                unknowns: ['no tests'],
            },
            'agent',
        );
        expect(summary.title).toBe('Pagination');

        const refreshed = await svc.refreshReview(opened.id);
        expect(refreshed.findings).toHaveLength(1);
        expect(refreshed.summary?.title).toBe('Pagination');

        const view = svc.getView(opened.id);
        const markdown = renderLocalReport(view, { language: 'en' });
        expect(markdown).toContain('Review of branch `feat/pagination`');
        expect(markdown).toContain('`app.ts:2`');
        expect(markdown).toContain('b is unused');
        expect(markdown).toContain('Adds a b export');
        expect(markdown).toContain('### Tests and scenarios');
        expect(markdown).toContain('tests: pagination — covered — list.ts:3 — size and empty list');
        expect(markdown).toContain('### Solution assessment');
        expect(markdown).toContain('a paged list');
        expect(markdown).toContain('Platform threads, reactions, CI checks, approvals and merge status are unavailable');
        expect(markdown).toContain('Findings were not published to GitLab/GitHub');
    });

    it('reads full files from git and serves rules without a platform', async () => {
        const root = await repo();
        const svc = service(root);
        const review = await svc.openLocal(root);
        const content = await svc.fileContent(review.id, 'list.ts');
        expect(content.lines[0]).toContain('export const items');
        const rules = await svc.rules(review.id);
        expect(Array.isArray(rules.warnings)).toBe(true);
        expect(svc.configOf(review.id)).not.toBeNull();
    });

    it('surfaces uncommitted changes in the view without changing the diff', async () => {
        const root = await repo();
        const svc = service(root);
        const first = await svc.openLocal(root);
        await writeFile(path.join(root, 'app.ts'), 'export const a = 1;\nexport const b = 3;\n');
        const second = await svc.openLocal(root);
        expect(second.id).toBe(first.id);
        expect(second.info.local?.dirty).toBe(1);
        expect(second.diff.find((file) => file.path === 'app.ts')?.hunks[0]?.lines.some((line) => line.text.includes('b = 3'))).toBe(false);
    });

    it('rejects a branch without changes against the base', async () => {
        const root = await repo();
        await run('git', ['checkout', '-q', 'main'], { cwd: root });
        const svc = service(root);
        await expect(svc.openLocal(root, { base: 'main' })).rejects.toThrow(/no changes/);
    });
});

describe('renderLocalReport', () => {
    it('states that there are no findings without inventing confidence', async () => {
        const root = await repo();
        const svc = service(root);
        const review = await svc.openLocal(root);
        const markdown = renderLocalReport(svc.getView(review.id), { language: 'en' });
        expect(markdown).toContain('No findings.');
        expect(markdown).toContain('There are no platform discussions');
        expect(markdown).toContain('Head');
    });
});
