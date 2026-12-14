import { describe, expect, it } from 'vitest';
import { DEFAULT_REVIEW_ROLES, REVIEW_ROLE_IDS, resolveReviewRole } from '../src/core/review-roles.js';

describe('review roles', () => {
    it('registers the verifier without adding it to the default plan', () => {
        expect(REVIEW_ROLE_IDS).toContain('verifier');
        expect(DEFAULT_REVIEW_ROLES).not.toContain('verifier');
    });

    it('resolves the verifier protocol in both languages', () => {
        const ru = resolveReviewRole('verifier', 'ru');
        const en = resolveReviewRole('verifier', 'en');
        expect(ru?.title).toBe('Верификатор');
        expect(en?.title).toBe('Verifier');
        expect(ru?.criteria).toEqual(['7', '12']);
        expect(ru?.instructions).toContain('confirmed | refuted | needs-evidence');
        expect(en?.instructions).toContain('confirmed | refuted | needs-evidence');
    });

    it('gives the tests role a scenario protocol in both languages', () => {
        const ru = resolveReviewRole('tests', 'ru');
        const en = resolveReviewRole('tests', 'en');
        expect(ru?.instructions).toContain('covered|partial|missing');
        expect(en?.instructions).toContain('covered|partial|missing');
        expect(ru?.instructions).toContain('откате');
        expect(en?.instructions).toContain('reverted');
        expect(DEFAULT_REVIEW_ROLES).toContain('tests');
    });

    it('registers design and marks whole-diff lenses', () => {
        expect(REVIEW_ROLE_IDS).toContain('design');
        expect(DEFAULT_REVIEW_ROLES).toContain('design');
        const design = resolveReviewRole('design', 'en');
        expect(design?.scope).toBe('full');
        expect(design?.criteria).toEqual(['11', '7', '5']);
        expect(design?.instructions).toContain('section 11');
        expect(resolveReviewRole('architecture', 'en')?.scope).toBe('full');
        expect(resolveReviewRole('verifier', 'en')?.scope).toBe('full');
        expect(resolveReviewRole('correctness', 'en')?.scope).toBe('shard');
    });

    it('gives every domain lens a protocol that tags the lens', () => {
        for (const id of ['security', 'performance', 'data', 'api', 'dependencies', 'observability', 'build', 'privacy', 'ux', 'concurrency', 'docs', 'compatibility']) {
            const role = resolveReviewRole(id, 'en');
            expect(role?.instructions).toBeTruthy();
            expect(role?.instructions).toContain('lens');
            expect(resolveReviewRole(id, 'ru')?.instructions).toContain('file:line');
        }
    });

    it('returns null for an unknown role', () => {
        expect(resolveReviewRole('nope', 'en')).toBeNull();
    });
});
