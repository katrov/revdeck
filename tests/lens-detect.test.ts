import { describe, expect, it } from 'vitest';
import { detectLenses, withDetectedLenses } from '../src/core/lens-detect.js';

const files = (...paths: string[]) => paths.map((path) => ({ path }));

describe('lens detection', () => {
    it('maps changed paths to lenses', () => {
        expect(detectLenses(files('db/migrations/0001.sql'))).toEqual(['data']);
        expect(detectLenses(files('src/auth/login.ts'))).toEqual(['security']);
        expect(detectLenses(files('api/openapi.yaml'))).toEqual(['api', 'compatibility']);
        expect(detectLenses(files('package-lock.json'))).toEqual(['dependencies']);
        expect(detectLenses(files('.github/workflows/ci.yml'))).toEqual(['build']);
        expect(detectLenses(files('ui/App.svelte'))).toEqual(['ux']);
    });

    it('keeps order and de-duplicates', () => {
        expect(detectLenses(files('db/migrate.ts', 'src/auth/x.ts', 'api/openapi.yaml'))).toEqual(['data', 'security', 'api', 'compatibility']);
    });

    it('appends detected lenses without duplicating configured ones', () => {
        expect(withDetectedLenses(['correctness', 'security'], files('src/auth/x.ts', 'db/migrate.ts'))).toEqual(['correctness', 'security', 'data']);
    });

    it('does not over-trigger on unrelated files', () => {
        expect(detectLenses(files('src/app.ts', 'src/util.ts'))).toEqual([]);
    });
});
