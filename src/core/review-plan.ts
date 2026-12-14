import { MAX_SHARDS } from './shard.js';
import type { ReviewRiskLevel } from './risk.js';
import type { ResolvedReviewRole } from './review-roles.js';

/**
 * Детерминированный план многоагентного ревью: какие линзы и на какие шарды
 * запускать. Линзы со `scope: full` смотрят весь diff одним проходом и не
 * шардятся; остальные проходят по каждому шарду. Задачи бьются на батчи по
 * числу агентов, чтобы лид не запускал 48 воркеров разом.
 */

/** Ниже этого числа файлов diff не шардится: один воркер осилит. */
export const MIN_SHARD_FILES = 40;
/** Целевой размер шарда в файлах; 300 файлов → 8 шардов. */
export const FILES_PER_SHARD = 40;

export interface ReviewPlanTask {
    role: string;
    /** 0 — полный diff (линза `full`), иначе индекс шарда 1..N. */
    shard: number;
}

export interface ReviewPlan {
    /** Число шардов: 1 — без шардирования. */
    shards: number;
    tasks: ReviewPlanTask[];
    batches: ReviewPlanTask[][];
    /** Крупный/рискованный diff: лид обязан прогнать верификатора после сбора кандидатов. */
    verify: boolean;
    reasons: string[];
}

export interface ReviewPlanInput {
    /** Роли в порядке из конфига, уже резолвленные. */
    roles: ResolvedReviewRole[];
    files: number;
    changedLines: number;
    risk: ReviewRiskLevel;
    /** Число параллельных агентов (1..8). */
    agents: number;
}

export function planReview(input: ReviewPlanInput): ReviewPlan {
    const { roles, files, changedLines, risk, agents } = input;
    const reasons: string[] = [];

    let shards = 1;
    if (files > MIN_SHARD_FILES) {
        shards = Math.max(1, Math.ceil(files / FILES_PER_SHARD));
        shards = Math.min(shards, MAX_SHARDS, Math.max(1, files));
        reasons.push(`shards:${shards}:files:${files}`);
    } else {
        reasons.push(`single-shard:files:${files}`);
    }
    if (changedLines > 1500) reasons.push(`large:lines:${changedLines}`);
    if (risk === 'high') reasons.push('risk:high');

    const tasks: ReviewPlanTask[] = [];
    for (const role of roles) {
        if (role.scope === 'full') {
            tasks.push({ role: role.id, shard: 0 });
        } else {
            for (let shard = 1; shard <= shards; shard += 1) tasks.push({ role: role.id, shard });
        }
    }

    const batchSize = Math.max(1, Math.min(Math.max(1, agents), 8));
    const batches: ReviewPlanTask[][] = [];
    for (let index = 0; index < tasks.length; index += batchSize) {
        batches.push(tasks.slice(index, index + batchSize));
    }

    const verify = risk === 'high' || shards > 1;

    return { shards, tasks, batches, verify, reasons };
}

/** Человекочитаемая метка шарда задачи. */
export function taskShardLabel(task: ReviewPlanTask, shards: number): string {
    return task.shard === 0 ? 'full' : `${task.shard}/${shards}`;
}
