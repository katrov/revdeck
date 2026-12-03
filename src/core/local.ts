import { createHash } from 'node:crypto';
import type { ProjectRef } from './projects.js';
import { tr } from './locale.js';
import type { ReviewInfo } from './types.js';

export interface LocalInfoInput {
    ref: ProjectRef;
    projectKey: string;
    root: string;
    branch: string;
    detached: boolean;
    base: string;
    baseSha: string;
    headSha: string;
    dirty: number;
    author: string;
    title: string;
    commits: { sha: string; subject: string }[];
    updatedAt: string;
}

/**
 * Идентификатор локального ревью привязан к рабочей копии и ветке: повторный
 * запуск обновляет тот же снимок, а не плодит новые ревью.
 */
export function localReviewId(projectKey: string, root: string, branch: string): string {
    return `local-${createHash('sha256').update(`${projectKey}|${root}|${branch}`).digest('hex').slice(0, 16)}`;
}

/** Описание локального ревью: коммиты ветки, а не текст MR. */
export function localDescription(input: Pick<LocalInfoInput, 'branch' | 'base' | 'baseSha' | 'commits'>): string {
    const lines: string[] = [
        tr(
            `Локальная ветка \`${input.branch}\` против \`${input.base}\`.`,
            `Local branch \`${input.branch}\` against \`${input.base}\`.`,
        ),
        tr(`Merge-base: \`${input.baseSha.slice(0, 12)}\`.`, `Merge-base: \`${input.baseSha.slice(0, 12)}\`.`),
    ];
    if (input.commits.length) {
        lines.push('', tr('### Коммиты', '### Commits'));
        for (const commit of input.commits) lines.push(`- \`${commit.sha}\` ${commit.subject}`);
    }
    return lines.join('\n');
}

export function buildLocalInfo(input: LocalInfoInput): ReviewInfo {
    return {
        // number фиктивный: локальное ревью не адресуется номером на платформе.
        ref: { ...input.ref, number: 0 },
        title: input.title,
        description: localDescription(input),
        author: input.author,
        authorName: input.author,
        state: 'local',
        draft: false,
        sourceBranch: input.branch,
        targetBranch: input.base,
        webUrl: '',
        local: {
            branch: input.branch,
            base: input.base,
            projectKey: input.projectKey,
            root: input.root,
            dirty: input.dirty,
            detached: input.detached,
        },
        commit: { base: input.baseSha, start: input.baseSha, head: input.headSha },
        updatedAt: input.updatedAt,
        stats: { files: 0, additions: 0, deletions: 0 },
    };
}

/** Ссылка UI на локальный снимок: та же форма, что у превью MR, плюс localId. */
export interface LocalPreviewRef {
    platform: 'local';
    host: string;
    project: string;
    number: number;
    localId: string;
    projectKey: string;
    branch: string;
    base: string;
}

export function localPreviewRef(view: { id: string; info: ReviewInfo }): LocalPreviewRef | null {
    const local = view.info.local;
    if (!local) return null;
    return {
        platform: 'local',
        host: view.info.ref.host,
        project: view.info.ref.project,
        number: 0,
        localId: view.id,
        projectKey: local.projectKey,
        branch: local.branch,
        base: local.base,
    };
}

/** base64url от JSON: формат совпадает с encodePreviewRef в UI. */
export function encodePreviewRef(ref: LocalPreviewRef): string {
    return Buffer.from(JSON.stringify(ref), 'utf8').toString('base64url');
}
