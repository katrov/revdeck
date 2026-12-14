import { describe, expect, it } from 'vitest';
import { planReview, taskShardLabel } from '../src/core/review-plan.js';
import { resolveReviewRole } from '../src/core/review-roles.js';

const roles = ['correctness', 'architecture', 'design', 'tests'].map((id) => resolveReviewRole(id, 'en')!);

describe('review plan', () => {
    it('keeps a small diff in one shard and runs every lens once', () => {
        const plan = planReview({ roles, files: 10, changedLines: 100, risk: 'medium', agents: 3 });
        expect(plan.shards).toBe(1);
        expect(plan.verify).toBe(false);
        expect(plan.tasks).toHaveLength(4);
        expect(plan.tasks.map((task) => task.role).sort()).toEqual(['architecture', 'correctness', 'design', 'tests']);
    });

    it('shards a large diff and multiplies per-shard lenses', () => {
        const plan = planReview({ roles, files: 300, changedLines: 8000, risk: 'high', agents: 8 });
        expect(plan.shards).toBe(8);
        expect(plan.verify).toBe(true);
        expect(plan.tasks.filter((task) => task.shard === 0)).toHaveLength(2); // architecture, design
        expect(plan.tasks.filter((task) => task.shard > 0)).toHaveLength(16); // correctness, tests × 8
        expect(plan.tasks).toHaveLength(18);
        for (const batch of plan.batches) expect(batch.length).toBeLessThanOrEqual(8);
    });

    it('caps shards at MAX_SHARDS and labels full tasks', () => {
        const plan = planReview({ roles, files: 5000, changedLines: 20_000, risk: 'high', agents: 8 });
        expect(plan.shards).toBeLessThanOrEqual(32);
        expect(taskShardLabel({ role: 'design', shard: 0 }, plan.shards)).toBe('full');
        expect(taskShardLabel({ role: 'correctness', shard: 3 }, plan.shards)).toBe(`3/${plan.shards}`);
    });

    it('batches tasks by the agent limit', () => {
        const plan = planReview({ roles, files: 300, changedLines: 8000, risk: 'high', agents: 3 });
        const flat = plan.batches.flat();
        expect(flat).toEqual(plan.tasks);
        for (const batch of plan.batches) expect(batch.length).toBeLessThanOrEqual(3);
    });
});
