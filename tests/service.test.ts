import { setLocale } from '../src/core/locale.js';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReviewService } from '../src/daemon/service.js';
import { Store } from '../src/daemon/store.js';
import { diffFileSizes, parseUnifiedDiff } from '../src/core/diff.js';
import { partitionShards } from '../src/core/shard.js';
import { VERSION } from '../src/version.js';
import type { CreateThreadInput, Provider, ReviewListItem, SubmitReviewInput, UploadInput } from '../src/providers/provider.js';
import type { DiffFile, Note, Reaction, ReviewInfo, ReviewRef, Thread } from '../src/core/types.js';

const PATCH = `diff --git a/src/app.ts b/src/app.ts
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,3 +1,4 @@
 const a = 1;
+const b = 2;
 const c = 3;
diff --git a/src/util.ts b/src/util.ts
new file mode 100644
--- /dev/null
+++ b/src/util.ts
@@ -0,0 +1,2 @@
+export const x = 1;
+export const y = 2;
`;

const TESTS_PATCH = `diff --git a/src/app.ts b/src/app.ts
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,3 +1,4 @@
 const a = 1;
+const b = 2;
 const c = 3;
diff --git a/src/list.test.ts b/src/list.test.ts
new file mode 100644
--- /dev/null
+++ b/src/list.test.ts
@@ -0,0 +1,4 @@
+import { expect, it } from 'vitest';
+it('adds b', () => {
+    expect(1).toBe(1);
+});
`;

class FakeProvider implements Provider {
    readonly platform = 'gitlab' as const;
    readonly capabilities = { reactions: true, resolve: true, nativeDrafts: true, attachments: true };
    readonly replies: { threadId: string; body: string }[] = [];
    readonly resolutions: { threadId: string; resolved: boolean }[] = [];
    readonly created: CreateThreadInput[] = [];
    readonly diffValue: DiffFile[] = parseUnifiedDiff(PATCH);
    readonly threadsValue: Thread[] = [
        {
            id: 'd1',
            path: 'src/app.ts',
            line: 2,
            side: 'new',
            resolvable: true,
            resolved: false,
            updatedAt: '2026-01-01T00:00:00Z',
            notes: [
                {
                    id: 'n1',
                    author: 'reviewer',
                    authorName: 'Reviewer',
                    createdAt: '2026-01-01T00:00:00Z',
                    body: 'Зачем здесь b?',
                    system: false,
                },
            ],
        },
    ];

    constructor(readonly ref: ReviewRef) {}

    async info(): Promise<ReviewInfo> {
        return {
            ref: this.ref,
            title: 'Add b',
            description: 'Description',
            author: 'author',
            authorName: 'Author',
            state: 'opened',
            draft: false,
            sourceBranch: 'feature',
            targetBranch: 'main',
            webUrl: 'https://gitlab.com/group/proj/-/merge_requests/7',
            commit: { base: 'a'.repeat(40), start: 'a'.repeat(40), head: 'b'.repeat(40) },
            updatedAt: '2026-01-01T00:00:00Z',
            stats: { files: 2, additions: 3, deletions: 0 },
        };
    }

    async diff(): Promise<DiffFile[]> {
        return this.diffValue;
    }

    readonly fileContents: Record<string, string> = {
        'src/app.ts': 'const a = 1;\nconst b = 2;\nconst c = 3;\n',
        'src/util.ts': 'export const x = 1;\nexport const y = 2;\n',
    };
    readonly fileContentCalls: string[] = [];

    async fileContent(path: string): Promise<string> {
        this.fileContentCalls.push(path);
        return this.fileContents[path] ?? '';
    }

    async threads(): Promise<Thread[]> {
        return this.threadsValue;
    }

    async currentUser() {
        return { username: 'me', name: 'Me' };
    }

    async list(): Promise<ReviewListItem[]> {
        return [];
    }

    async findByBranch(): Promise<ReviewRef | null> {
        return null;
    }

    async reply(thread: Thread, body: string): Promise<Note> {
        this.replies.push({ threadId: thread.id, body });
        return { id: 'n2', author: 'me', authorName: '', createdAt: '2026-01-01T00:00:00Z', body, system: false };
    }

    async resolve(threadId: string, resolved: boolean): Promise<void> {
        this.resolutions.push({ threadId, resolved });
    }

    readonly reactionsValue: { noteId: string; name: string; mine: boolean }[] = [];
    readonly reviewReactionsValue: Reaction[] = [];

    async reviewReactions() {
        return this.reviewReactionsValue;
    }

    async reactToReview(emoji: string) {
        const index = this.reviewReactionsValue.findIndex((item) => item.name === emoji);
        if (index >= 0) {
            this.reviewReactionsValue.splice(index, 1);
            return { active: false };
        }
        this.reviewReactionsValue.push({ name: emoji, count: 1, users: ['me'], mine: true });
        return { active: true };
    }

    async reactions(noteId: string) {
        return this.reactionsValue
            .filter((item) => item.noteId === noteId)
            .map((item) => ({ name: item.name, count: 1, users: ['me'], mine: item.mine }));
    }

    async react(noteId: string, emoji: string) {
        const index = this.reactionsValue.findIndex((item) => item.noteId === noteId && item.name === emoji);
        if (index >= 0) {
            this.reactionsValue.splice(index, 1);
            return { active: false };
        }
        this.reactionsValue.push({ noteId, name: emoji, mine: true });
        return { active: true };
    }

    readonly uploads: UploadInput[] = [];

    async updateNote(noteId: string, body: string) {
        for (const thread of this.threadsValue) {
            const note = thread.notes.find((item) => item.id === noteId);
            if (note) note.body = body;
        }
    }

    async deleteNote(noteId: string) {
        for (const thread of this.threadsValue) {
            const index = thread.notes.findIndex((item) => item.id === noteId);
            if (index >= 0) thread.notes.splice(index, 1);
        }
    }

    async upload(input: UploadInput) {
        this.uploads.push(input);
        const url = `https://gitlab.example.com/uploads/abc/${input.name}`;
        return { name: input.name, url, markdown: `![${input.name}](${url})` };
    }

    readonly submittedReviews: SubmitReviewInput[] = [];

    async readiness() {
        return {
            checks: [{ id: 'check-1', name: 'unit', status: 'success' as const, url: null }],
            approvals: { approved: 1, required: 1, changesRequested: 0 },
            errors: [],
            checkedAt: '2026-01-01T00:00:00Z',
        };
    }

    async submitReview(input: SubmitReviewInput): Promise<{ id: string }> {
        this.submittedReviews.push(input);
        return { id: `review-${this.submittedReviews.length}` };
    }

    async createThread(input: CreateThreadInput) {
        this.created.push(input);
        return { discussionId: `d-${this.created.length}`, noteId: `n-${this.created.length}` };
    }
}

class FakeTestsProvider extends FakeProvider {
    override async diff(): Promise<DiffFile[]> {
        return parseUnifiedDiff(TESTS_PATCH);
    }
}

class FakeShardedProvider extends FakeProvider {
    override async diff(): Promise<DiffFile[]> {
        return Array.from({ length: 45 }, (_, index) => ({
            path: `src/f${index}.ts`,
            oldPath: `src/f${index}.ts`,
            status: 'modified' as const,
            binary: false,
            hunks: [],
        }));
    }
}

let root: string;
let store: Store;
let service: ReviewService;
let provider: FakeProvider;

beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'revdeck-test-'));
    await mkdir(path.join(root, 'docs'), { recursive: true });
    await writeFile(path.join(root, 'AGENTS.md'), '# Agents\n\nОбщие правила.\n');
    await writeFile(path.join(root, 'docs', 'Styleguide.md'), '# Style\n\n## Нейминг\n\nПравило нейминга.\n\n## Другое\n\nНет.\n');
    await writeFile(
        path.join(root, '.revdeck.yml'),
        `version: 1
provider: { type: gitlab }
rules:
  sources: [AGENTS.md]
  map:
    - match: "src/**"
      docs: [docs/Styleguide.md#Нейминг]
`,
    );
    store = new Store(':memory:');
    service = new ReviewService({
        store,
        providerFactory: async (ref) => {
            if (ref.number === 8) return new FakeTestsProvider(ref);
            if (ref.number === 9) return new FakeShardedProvider(ref);
            if (!provider || provider.ref.number !== ref.number || provider.ref.project !== ref.project) provider = new FakeProvider(ref);
            return provider;
        },
        fetchImpl: async () =>
            new Response(JSON.stringify({ latest: '99.0.0' }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        syncIntervalMs: 0,
    });
});

afterEach(() => {
    service.close();
});

async function open() {
    return service.openReview(root, { input: 'https://gitlab.com/group/proj/-/merge_requests/7' });
}

setLocale('ru');

describe('ReviewService', () => {
    it('previews an MR without creating a review', async () => {
        const preview = await service.openPreview({ root, input: 'https://gitlab.com/group/proj/-/merge_requests/7' });
        expect(preview.id).toMatch(/^preview-/);
        expect(preview.readOnly).toBe(true);
        expect(preview.files).toHaveLength(2);
        expect(preview.threads).toHaveLength(1);
        expect(service.listReviews()).toHaveLength(0);
        expect(service.qualityMetrics().reviews.total).toBe(0);
        expect(service.diffFile(preview.id, 'src/app.ts')?.hunks).toHaveLength(1);
    });

    it('returns platform readiness and caches it', async () => {
        const review = await open();
        const first = await service.readiness(review.id);
        expect(first.checks[0]).toMatchObject({ name: 'unit', status: 'success' });
        expect(first.approvals).toMatchObject({ approved: 1, required: 1 });
        expect(await service.readiness(review.id)).toBe(first);
    });

    it('reports a newer version from npm and caches it', async () => {
        const first = await service.updateInfo(true);
        expect(first).toMatchObject({ enabled: true, current: VERSION, latest: '99.0.0', updateAvailable: true });
        expect(first.releaseUrl).toBe('https://github.com/katrov/revdeck/releases/tag/v99.0.0');
        expect(await service.updateInfo()).toBe(first);
    });

    it('opens a review and builds a view with snippets', async () => {
        const review = await open();
        expect(review.id).toBe('gitlab:gitlab.com/group/proj!7');
        expect(review.info.title).toBe('Add b');
        expect(review.diff).toHaveLength(2);
        expect(review.threads).toHaveLength(1);
        expect(review.errors).toEqual([]);
        const view = service.getView(review.id);
        expect(view.files).toHaveLength(2);
        expect(view.stats).toEqual({ files: 2, additions: 3, deletions: 0 });
        expect(view.threads[0]!.snippet?.some((line) => line.target)).toBe(true);
    });

    it('serves the full file content for expanding hidden diff lines', async () => {
        const review = await open();
        const content = await service.fileContent(review.id, 'src/app.ts');
        expect(content).toEqual({
            path: 'src/app.ts',
            side: 'head',
            lines: ['const a = 1;', 'const b = 2;', 'const c = 3;'],
            totalLines: 3,
            truncated: false,
        });
        // Повторный запрос идёт из кэша, а не из провайдера.
        await service.fileContent(review.id, 'src/app.ts');
        expect(provider.fileContentCalls).toEqual(['src/app.ts']);
        await expect(service.fileContent(review.id, 'src/missing.ts')).rejects.toMatchObject({ status: 404 });
    });

    it('records a review version when history is enabled', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
review:
  history: { enabled: true, keep: 5 }
rules: { sources: [AGENTS.md] }
`,
        );
        const review = await open();
        const versions = service.listVersions(review.id);
        expect(versions).toHaveLength(1);
        expect(versions[0]!.headSha).toBe('b'.repeat(40));
        expect(versions[0]!.findings).toBe(0);
    });

    it('resolves custom review roles into the context plan', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
review:
  agents: 1
  roles: [accessibility]
  customRoles:
    accessibility:
      title: Accessibility
      description: Keyboard and ARIA.
      criteria: ["9"]
      focus: a11y
rules: { sources: [AGENTS.md] }
`,
        );
        const review = await open();
        const rules = await service.rules(review.id);
        expect(rules.agents).toBe(1);
        expect(rules.roles[0]).toMatchObject({ id: 'accessibility', title: 'Accessibility', description: 'Keyboard and ARIA.' });
    });

    it('computes review analytics including rejected suggestions', async () => {
        const review = await open();
        const findings = service.setFindings(review.id, [
            { level: 'major', file: 'src/app.ts', line: 2, title: 'accepted', body: 'a', comment: 'a' },
            { level: 'minor', file: 'src/app.ts', line: 3, title: 'rejected', body: 'b', comment: 'b' },
        ]);
        service.setDecisions(review.id, {
            [findings[0]!.id]: { decision: 'accept', note: '' },
            [findings[1]!.id]: { decision: 'reject', note: 'not worth it' },
        });
        const analytics = service.analytics(review.id);
        expect(analytics.findings.total).toBe(2);
        expect(analytics.findings.accepted).toBe(1);
        expect(analytics.findings.rejected).toBe(1);
        expect(analytics.acceptanceRate).toBe(0.5);
        expect(analytics.rejections[0]!.note).toBe('not worth it');
    });

    it('enforces review.readOnly on mutations', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
review: { readOnly: true }
rules: { sources: [AGENTS.md] }
`,
        );
        const review = await open();
        expect(review.readOnly).toBe(true);
        expect(service.getView(review.id).readOnly).toBe(true);
        expect(() => service.setSummary(review.id, { title: 'x' })).toThrow(/read-only/);
        expect(() => service.setFindings(review.id, [])).toThrow(/read-only/);
        expect(() => service.setDraft(review.id, 'd1', { body: 'x' })).toThrow(/read-only/);
    });

    it('requires a tests ledger when the diff adds tests', async () => {
        const review = await service.openReview(root, { input: 'https://gitlab.com/group/proj/-/merge_requests/8' });
        expect(review.diff.map((file) => file.path)).toContain('src/list.test.ts');
        expect(() => service.setSummary(review.id, { title: 'Add b', coverage: ['src/app.ts — прочитан'] })).toThrow(/tests:/);
        const saved = service.setSummary(review.id, {
            title: 'Add b',
            coverage: [
                'src/app.ts — прочитан',
                'tests: adds b — covered — src/list.test.ts:2 — проверяет только заглушку',
                'tests: not checked — e2e не запускались',
            ],
        });
        expect(saved.coverage).toHaveLength(3);
        expect(service.getReview(review.id).summary?.coverage).toContain('tests: adds b — covered — src/list.test.ts:2 — проверяет только заглушку');
    });

    it('requires a lens ledger when the review is sharded', async () => {
        const review = await service.openReview(root, { input: 'https://gitlab.com/group/proj/-/merge_requests/9' });
        expect(review.diff).toHaveLength(45);
        expect(() => service.setSummary(review.id, { title: 'Big', coverage: ['src/f0.ts — прочитан'] })).toThrow(/lens:/);
        const saved = service.setSummary(review.id, {
            title: 'Big',
            coverage: [
                'src/f0.ts — прочитан',
                'lens: correctness — 1/2 — checked',
                'lens: correctness — 2/2 — checked',
                'lens: architecture — full — checked',
                'lens: design — full — alternatives',
                'lens: tests — 1/2 — checked',
                'lens: tests — 2/2 — checked',
            ],
        });
        expect(saved.coverage).toHaveLength(7);
        expect(service.getReview(review.id).summary?.coverage).toContain('lens: design — full — alternatives');
    });

    it('stores summary and validates findings against the diff', async () => {
        const review = await open();
        service.setSummary(review.id, {
            title: 'Add b',
            scope: 'main...feature',
            summary: 'Добавляет b.',
            assessment: 'Альтернатива — вынести в util; выбранный вариант проще, но создаёт неявную связь слоёв.',
            changes: ['b'],
            focus: ['зачем b'],
            coverage: ['src/app.ts — прочитан'],
            unknowns: ['тесты не запускались'],
            duplicates: ['уже в треде'],
            ruleCandidates: ['правило для src'],
        });
        expect(service.getReview(review.id).summary?.summary).toBe('Добавляет b.');
        expect(service.getReview(review.id).summary?.assessment).toContain('Альтернатива — вынести в util');
        expect(service.getReview(review.id).summary).toMatchObject({
            coverage: ['src/app.ts — прочитан'],
            unknowns: ['тесты не запускались'],
            duplicates: ['уже в треде'],
            ruleCandidates: ['правило для src'],
        });

        expect(() => service.setFindings(review.id, [{ file: 'src/app.ts', line: 99, title: 'x', body: 'y' }])).toThrow(/не входит в diff/);
        expect(() => service.setFindings(review.id, [{ level: 'major', file: 'src/app.ts', line: 2, title: 'x', body: '', comment: 'x' }])).toThrow(/body/);
        const saved = service.setFindings(review.id, [
            {
                level: 'major',
                file: 'src/app.ts',
                line: 2,
                title: 'b не используется',
                body: 'b нигде не читается',
                comment: 'b не используется',
                agentNote: 'проверь вызовы',
            },
        ]);
        expect(saved).toHaveLength(1);
        expect(saved[0]!.status).toBe('draft');
        expect(saved[0]!.agentNote).toBe('проверь вызовы');
        expect(saved[0]!.id).toMatch(/^f-/);
    });

    it('keeps findings stable across revisions and marks stale ones', async () => {
        const review = await open();
        const first = service.setFindings(review.id, [
            { level: 'major', file: 'src/app.ts', line: 2, title: 'b не используется', body: 'old', comment: 'old' },
        ]);
        const second = service.setFindings(review.id, [
            { level: 'major', file: 'src/app.ts', line: 2, title: 'b не используется', body: 'new', comment: 'new' },
        ]);
        expect(second[0]!.id).toBe(first[0]!.id);
        expect(second[0]!.comment).toBe('new');

        // Замечание исчезло из нового набора: сервис помечает его stale, а не удаляет.
        expect(service.setFindings(review.id, [])[0]!.status).toBe('stale');
    });

    it('requires an approval bound to the exact plan and publishes idempotently', async () => {
        const review = await open();
        service.setDraft(review.id, 'd1', { body: 'b нужен для отладки' });
        const preview = service.previewPublish(review.id, 'reply', ['d1']);
        expect(preview.plan.items).toHaveLength(1);

        expect(() => service.approve(review.id, 'reply', ['d1'], 'bad-hash')).toThrow(/изменился/);
        const approval = service.approve(review.id, 'reply', ['d1'], preview.plan.hash);
        const result = await service.publish(review.id, approval.id);
        expect(result.results[0]!.ok).toBe(true);
        expect(provider.replies).toEqual([{ threadId: 'd1', body: 'b нужен для отладки' }]);

        // Повторное использование подтверждения запрещено.
        await expect(service.publish(review.id, approval.id)).rejects.toThrow(/использовано/);
        // Повторный preview видит, что текст уже опубликован.
        const again = service.previewPublish(review.id, 'reply', ['d1']);
        expect(again.plan.items).toHaveLength(0);
        expect(again.warnings[0]).toMatch(/уже опубликован/);
    });

    it('publishes the review summary with a verdict', async () => {
        const review = await open();
        service.setSummary(review.id, {
            title: 'Idempotency',
            scope: 'main...feature',
            summary: 'Adds idempotency keys.',
            changes: ['POST /refunds requires a key'],
            focus: ['concurrent requests'],
            coverage: ['src/app.ts'],
            unknowns: ['integration test not run'],
        });
        const preview = service.previewPublish(review.id, 'review', ['review'], 'approve');
        expect(preview.plan.items).toHaveLength(1);
        expect(preview.plan.items[0]).toMatchObject({ kind: 'review', id: 'review', verdict: 'approve' });
        expect(preview.plan.items[0]!.body).toContain('## Idempotency');
        expect(preview.plan.items[0]!.body).toContain('### Что не проверено');
        const approval = service.approve(review.id, 'review', ['review'], preview.plan.hash, 'approve');
        const result = await service.publish(review.id, approval.id);
        expect(result.results[0]!.ok).toBe(true);
        expect(provider.submittedReviews).toEqual([{ body: preview.plan.items[0]!.body, verdict: 'approve' }]);
    });

    it('publishes a finding as a line comment and posts a general comment without line', async () => {
        const review = await open();
        service.setFindings(review.id, [
            { level: 'minor', file: 'src/app.ts', line: 2, title: 'a', body: 'a', comment: 'комментарий к строке' },
            { level: 'question', file: 'src/util.ts', line: null, title: 'b', body: 'b', comment: 'общий комментарий' },
        ]);
        const ids = service.getReview(review.id).findings.map((finding) => finding.id);
        const plan = service.previewPublish(review.id, 'finding', ids);
        expect(plan.plan.items).toHaveLength(2);
        expect(plan.plan.items[0]!.body).toContain('🟨 **minor**');
        expect(plan.plan.items[1]!.body).toContain('🟦 **question**');
        expect(plan.plan.items[1]!.body).toContain('общий комментарий');
        expect(plan.plan.items[1]!.body).toContain('src/util.ts');
        const approval = service.approve(review.id, 'finding', ids, plan.plan.hash);
        const result = await service.publish(review.id, approval.id);
        expect(result.results.every((item) => item.ok)).toBe(true);
        expect(provider.created[0]).toMatchObject({ file: 'src/app.ts', line: 2, oldLine: null });
        expect(provider.created[0]!.body).toContain('🟨 **minor**');
        expect(provider.created[1]).toMatchObject({ file: 'src/util.ts', line: null });
        expect(provider.created[1]!.body).toContain('🟦 **question**');
        expect(service.getReview(review.id).findings.every((finding) => finding.status === 'published')).toBe(true);
    });

    it('resolves threads only when the draft asks for a change', async () => {
        const review = await open();
        service.setDraft(review.id, 'd1', { body: 'ok', resolve: true });
        const preview = service.previewPublish(review.id, 'reply', ['d1']);
        const approval = service.approve(review.id, 'reply', ['d1'], preview.plan.hash);
        await service.publish(review.id, approval.id);
        expect(provider.resolutions).toEqual([{ threadId: 'd1', resolved: true }]);
    });

    it('edits and deletes only the current user comments', async () => {
        const review = await open();
        provider.threadsValue[0]!.notes.push({
            id: 'mine',
            author: 'me',
            authorName: 'Me',
            createdAt: '2026-01-01T00:00:00Z',
            body: 'old',
            system: false,
        });
        await service.refreshReview(review.id);
        await expect(service.updateComment(review.id, 'n1', 'hacked')).rejects.toThrow(/свой/);
        await service.updateComment(review.id, 'mine', 'new text');
        expect(service.getReview(review.id).threads[0]!.notes.find((note) => note.id === 'mine')!.body).toBe('new text');
        await service.deleteComment(review.id, 'mine');
        expect(service.getReview(review.id).threads[0]!.notes.some((note) => note.id === 'mine')).toBe(false);
    });

    it('stores review-level questions and agent replies', async () => {
        const review = await open();
        const question = service.addAgentMessage(review.id, '  Explain the task  ', 'human');
        expect(question).toMatchObject({ role: 'human', text: 'Explain the task' });
        const answer = service.addAgentMessage(review.id, 'It adds b', 'agent');
        expect(answer.role).toBe('agent');
        expect(service.getReview(review.id).agentMessages).toEqual([question, answer]);
    });

    it('aggregates quality metrics from events and current decisions', async () => {
        const review = await open();
        service.setSummary(
            review.id,
            { title: 'x', scope: 'y', summary: 'z', changes: [], focus: [], coverage: ['src/app.ts'], unknowns: ['tests'] },
            'agent',
        );
        service.setFindings(
            review.id,
            [{ level: 'major', file: 'src/app.ts', line: 2, title: 'x', body: 'y', rule: 'AGENTS.md#review', lens: 'security' }],
            'agent',
        );
        service.setDecisions(review.id, { [service.getReview(review.id).findings[0]!.id]: { decision: 'accept', note: 'ok' } }, 'human');
        const metrics = service.qualityMetrics();
        expect(metrics.events).toBeGreaterThan(0);
        expect(metrics.findings).toMatchObject({ total: 1, accepted: 1, withRule: 1 });
        expect(metrics.findings.byLens).toMatchObject({ security: { total: 1, accepted: 1, rejected: 0 } });
        expect(metrics.coverage).toMatchObject({ reviewsWithCoverage: 1, coverageItems: 1, unknownItems: 1 });
        expect(metrics.process).toMatchObject({ duplicates: 0, ruleCandidates: 0 });
        expect(metrics.rates.acceptance).toBe(1);
        expect(metrics.actors.agent).toBeGreaterThan(0);
        expect(metrics.actors.human).toBeGreaterThan(0);
    });

    it('loads and toggles reactions on the MR/PR itself', async () => {
        const review = await open();
        provider.reviewReactionsValue.push({ name: 'heart', count: 1, users: ['reviewer'], mine: false });
        await service.refreshReview(review.id);
        expect(service.getReview(review.id).reactions).toEqual([{ name: 'heart', count: 1, users: ['reviewer'], mine: false }]);
        const toggled = await service.reactToReview(review.id, 'rocket');
        expect(toggled.active).toBe(true);
        expect(toggled.reactions).toEqual([
            { name: 'heart', count: 1, users: ['reviewer'], mine: false },
            { name: 'rocket', count: 1, users: ['me'], mine: true },
        ]);
    });

    it('toggles reactions on a platform note and returns the fresh list', async () => {
        const review = await open();
        const added = await service.react(review.id, 'n1', 'thumbsup');
        expect(added.active).toBe(true);
        expect(added.reactions).toEqual([{ name: 'thumbsup', count: 1, users: ['me'], mine: true }]);
        expect(await service.reactions(review.id, ['n1', 'missing'])).toEqual({
            n1: [{ name: 'thumbsup', count: 1, users: ['me'], mine: true }],
        });
        const removed = await service.react(review.id, 'n1', 'thumbsup');
        expect(removed.active).toBe(false);
        expect(removed.reactions).toEqual([]);
        await expect(service.react(review.id, 'n1', 'nope')).rejects.toThrow(/неизвестная реакция/);
    });

    it('uploads a validated attachment and returns an absolute link', async () => {
        const review = await open();
        const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
        const attachment = await service.uploadAttachment(review.id, {
            name: 'shot.png',
            contentType: 'image/png',
            data: png.toString('base64'),
        });
        expect(attachment.url).toBe('https://gitlab.example.com/uploads/abc/shot.png');
        expect(attachment.markdown).toBe('![shot.png](https://gitlab.example.com/uploads/abc/shot.png)');
        expect(provider.uploads[0]).toMatchObject({ name: 'shot.png', contentType: 'image/png' });

        await expect(
            service.uploadAttachment(review.id, { name: 'evil.svg', contentType: 'image/svg+xml', data: png.toString('base64') }),
        ).rejects.toThrow(/разрешены/);
        await expect(
            service.uploadAttachment(review.id, { name: 'fake.png', contentType: 'image/png', data: Buffer.from('not a png').toString('base64') }),
        ).rejects.toThrow(/не совпадает/);
    });

    it('builds effective rules for changed paths', async () => {
        const review = await open();
        const rules = await service.rules(review.id);
        expect(rules.configPath).toBe('.revdeck.yml');
        expect(rules.markdown).toContain('Правило нейминга');
        expect(rules.markdown).not.toContain('Нет.');
        expect(rules.checks).toEqual([]);
        expect(rules.language).toBe('en');
    });

    it('scopes rules to the shard files', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
rules:
  map:
    - match: "src/app.ts"
      docs: [docs/Styleguide.md#Нейминг]
    - match: "src/util.ts"
      docs: [AGENTS.md]
`,
        );
        const review = await open();
        const buckets = partitionShards(diffFileSizes(parseUnifiedDiff(PATCH)), 2);
        const utilShard = buckets.findIndex((bucket) => bucket.some((file) => file.path === 'src/util.ts'));
        expect(utilShard).toBeGreaterThanOrEqual(0);
        const scoped = await service.rules(review.id, { index: utilShard + 1, count: 2 });
        expect(scoped.markdown).toContain('Общие правила');
        expect(scoped.markdown).not.toContain('Правило нейминга');
        const full = await service.rules(review.id);
        expect(full.markdown).toContain('Правило нейминга');
    });

    it('stores executed checks as evidence and keeps the latest run per check', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
rules: { sources: [AGENTS.md] }
checks:
  - id: ok
    name: OK
    argv: [node, -e, "process.exit(0)"]
  - id: bad
    name: Bad
    argv: [node, -e, "process.exit(2)"]
`,
        );
        const review = await open();
        const results = await service.runChecks(review.id, { allowRun: true });
        expect(results.map((item) => item.status).sort()).toEqual(['failed', 'passed']);
        const runs = service.checkRuns(review.id);
        expect(runs).toHaveLength(2);
        // commit измеряется в рабочей копии; временный каталог без git даёт пустой SHA.
        expect(runs.find((run) => run.checkId === 'ok')).toMatchObject({ status: 'passed', exitCode: 0, commitSha: '' });
        expect(runs.find((run) => run.checkId === 'bad')).toMatchObject({ status: 'failed', exitCode: 2 });
        expect((await service.rules(review.id)).runs).toHaveLength(2);

        // Неподтверждённый запуск не становится доказательством.
        await service.runChecks(review.id, { allowRun: false });
        expect(service.checkRuns(review.id)).toHaveLength(2);

        // Повторный запуск обновляет последний прогон, а не добавляет третий.
        await service.runChecks(review.id, { allowRun: true });
        expect(service.checkRuns(review.id)).toHaveLength(2);
    });

    it('records the measured working-copy HEAD, not the review snapshot head', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
rules: { sources: [AGENTS.md] }
checks:
  - id: ok
    name: OK
    argv: [node, -e, "process.exit(0)"]
`,
        );
        const { run } = await import('../src/core/exec.js');
        const { headSha } = await import('../src/core/git.js');
        await run('git', ['init', '-q'], { cwd: root });
        await run('git', ['add', '-A'], { cwd: root });
        await run('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: root });
        const head = await headSha(root);
        expect(head).toMatch(/^[0-9a-f]{40}$/);
        const review = await open();
        await service.runChecks(review.id, { allowRun: true });
        const run_ = service.checkRuns(review.id)[0]!;
        expect(run_.commitSha).toBe(head);
        // Снимок ревью смотрит на другой коммит — прогон не может считаться актуальным.
        expect(run_.commitSha).not.toBe('b'.repeat(40));
    });

    it('records a failed spawn as error, not as a failed check', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
rules: { sources: [AGENTS.md] }
checks:
  - id: missing
    name: Missing
    argv: [revdeck-command-that-does-not-exist]
`,
        );
        const review = await open();
        const results = await service.runChecks(review.id, { allowRun: true });
        expect(results[0]).toMatchObject({ status: 'error', exitCode: null });
        // Команда не выполнялась — доказательством быть не может.
        expect(service.checkRuns(review.id)).toHaveLength(0);
    });

    it('rejects an out-of-range shard instead of silently returning all rules', async () => {
        const review = await open();
        await expect(service.rules(review.id, { index: 1, count: 999 })).rejects.toThrow(/шард/);
        await expect(service.rules(review.id, { index: 0, count: 1 })).rejects.toThrow(/шард/);
    });

    it('builds review evidence from the snapshot and events', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
rules: { sources: [AGENTS.md] }
checks:
  - id: ok
    name: OK
    argv: [node, -e, "process.exit(0)"]
  - id: bad
    name: Bad
    argv: [node, -e, "process.exit(2)"]
`,
        );
        const review = await open();
        await service.runChecks(review.id, { allowRun: true });
        const evidence = await service.evidence(review.id);
        expect(evidence.review.headSha).toBe('b'.repeat(40));
        expect(evidence.rules.documents.length).toBeGreaterThan(0);
        expect(evidence.rules.documents[0]!.hash).toMatch(/^[0-9a-f]{16}$/);
        expect(evidence.checks.planned.map((check) => check.id).sort()).toEqual(['bad', 'ok']);
        expect(evidence.checks.runs).toHaveLength(2);
        expect(evidence.decisions).toEqual({ accepted: 0, rejected: 0, discussed: 0, pending: 0 });
        expect(evidence.timeline.some((event) => event.type === 'checks.run')).toBe(true);
        // Паспорту нужен свежий хвост событий, а не первые 200 строк журнала.
        const latest = store.recentEvents(review.id, 1);
        expect(latest).toHaveLength(1);
        expect(latest[0]!.type).toBe('checks.run');
    });

    it('keeps only the last 200 events in the evidence timeline', async () => {
        const review = await open();
        for (let index = 0; index < 205; index++) {
            store.recordEvent({
                at: new Date(2026, 0, 1, 0, 0, index).toISOString(),
                reviewId: review.id,
                actor: 'system',
                type: `test.event.${index}`,
                payload: null,
            });
        }
        const evidence = await service.evidence(review.id);
        expect(evidence.timeline).toHaveLength(200);
        expect(evidence.timeline.at(-1)?.type).toBe('test.event.204');
        expect(evidence.timeline[0]?.type).not.toBe('review.opened');
    });

    it('removes a review from the local list without touching the platform', async () => {
        const review = await open();
        service.removeReview(review.id);
        expect(service.listReviews()).toEqual([]);
        expect(() => service.getReview(review.id)).toThrow(/не найдено/);
    });

    it('reports multiple reviews', async () => {
        await open();
        const items = service.listReviews();
        expect(items).toHaveLength(1);
        expect(items[0]!.project).toBe('group/proj');
    });

    it('builds a feature context with contract, profiles and notes', async () => {
        await writeFile(path.join(root, 'docs', 'AppContext.md'), '# App profile\n\nRefunds service.\n');
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab }
context:
  sources: [docs/AppContext.md]
rules:
  sources: [AGENTS.md]
`,
        );
        const api = await open();
        const web = await service.openReview(root, { input: 'https://gitlab.com/group/other/-/merge_requests/9' });
        const feature = service.createFeature({
            title: 'Checkout v2',
            brief: 'Goal: idempotent refunds.',
            contract: `openapi: 3.1.0
info: { title: Refunds API, version: '1' }
paths:
  /refunds:
    post:
      operationId: createRefund
      parameters:
        - { name: Idempotency-Key, in: header, required: true, schema: { type: string } }
      responses:
        '200': { description: ok }
`,
            reviews: [
                { review: api.id, role: 'api' },
                { review: web.id, role: 'ui' },
            ],
        });
        expect(feature.reviews).toBe(2);
        expect(feature.projects).toHaveLength(2);
        expect(service.listFeatures('gitlab:gitlab.com/group/proj').map((item) => item.id)).toEqual([feature.id]);
        expect(service.listFeatures('gitlab:gitlab.com/group/other').map((item) => item.id)).toEqual([feature.id]);

        const featureEvents: string[] = [];
        service.events.on('feature', (event: { featureId: string }) => featureEvents.push(event.featureId));
        service.addFeatureNote(feature.id, { kind: 'finding', level: 'major', title: 'Contract gap', body: 'Client header.' });
        expect(featureEvents).toContain(feature.id);
        const context = await service.featureContext(feature.id);
        expect(context.markdown).toContain('# Фича: Checkout v2');
        expect(context.markdown).toContain('Goal: idempotent refunds.');
        expect(context.markdown).toContain('POST /refunds');
        expect(context.markdown).toContain('Idempotency-Key');
        expect(context.markdown).toContain('Профили приложений');
        expect(context.markdown).toContain('Refunds service.');
        expect(context.markdown).toContain('Contract gap');
        expect(context.markdown).toContain('group/proj');
        expect(context.markdown).toContain('group/other');
        expect(context.markdown).toContain('api');
        expect(context.markdown).toContain('ui');
        const compact = await service.featureContext(feature.id, { maxBytes: 1200 });
        expect(compact.markdown.length).toBeLessThanOrEqual(1200);
        expect(() => service.removeReview(api.id)).toThrow(/фич/);
    });

    it('rejects a review URL from another configured project', async () => {
        await writeFile(
            path.join(root, '.revdeck.yml'),
            `version: 1
provider: { type: gitlab, host: gitlab.com, project: group/proj }
`,
        );
        await expect(
            service.openReview(root, { input: 'https://gitlab.com/group/other/-/merge_requests/9' }),
        ).rejects.toThrow(/рабочая копия|working copy/);
    });
});
