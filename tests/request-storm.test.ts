import { describe, expect, it } from 'vitest';
import { createRequestStormWatch, STORM_LIMIT } from '../ui/src/lib/request-storm.js';

describe('request storm watch', () => {
    it('stays quiet below the limit', () => {
        const watch = createRequestStormWatch({ limit: 3, windowMs: 1_000 });
        expect([1, 2, 3].map((at) => watch.record('/api/state', at))).toEqual([false, false, false]);
    });

    it('warns once when one path floods an endpoint', () => {
        const watch = createRequestStormWatch({ limit: 3, windowMs: 1_000 });
        const results = [0, 100, 200, 300, 400, 500].map((at) => watch.record('/api/readiness', at));
        expect(results.slice(0, 4)).toEqual([false, false, false, true]);
        // Всплеск уже отрапортован: следующие секунды молчат, чтобы не залить консоль.
        expect(results.slice(4)).toEqual([false, false]);
    });

    it('reports a new storm after the silence window', () => {
        const watch = createRequestStormWatch({ limit: 2, windowMs: 1_000, silenceMs: 5_000 });
        expect(watch.record('/api/codeowners', 0)).toBe(false);
        expect(watch.record('/api/codeowners', 10)).toBe(false);
        expect(watch.record('/api/codeowners', 20)).toBe(true);
        expect(watch.record('/api/codeowners', 5_500)).toBe(false);
        expect(watch.record('/api/codeowners', 5_510)).toBe(false);
        expect(watch.record('/api/codeowners', 5_520)).toBe(true);
    });

    it('does not count requests that fell out of the window', () => {
        const watch = createRequestStormWatch({ limit: 2, windowMs: 1_000 });
        // Ровный поллинг: одно обращение в секунду — это не шторм, сколько бы он ни шёл.
        const results = [0, 1_000, 2_000, 3_000, 4_000, 5_000].map((at) => watch.record('/api/state', at));
        expect(results).toEqual([false, false, false, false, false, false]);
    });

    it('keeps paths independent', () => {
        const watch = createRequestStormWatch({ limit: 1, windowMs: 1_000 });
        expect(watch.record('/api/a', 0)).toBe(false);
        expect(watch.record('/api/b', 1)).toBe(false);
        expect(watch.record('/api/a', 2)).toBe(true);
        expect(watch.record('/api/b', 3)).toBe(true);
    });

    it('uses a threshold high enough for real screens', () => {
        expect(STORM_LIMIT).toBeGreaterThanOrEqual(20);
    });
});
