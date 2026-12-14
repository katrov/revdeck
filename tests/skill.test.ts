import { describe, expect, it } from 'vitest';
import { SKILL_DOCUMENTS, loadSkillDocument } from '../src/core/skill.js';

describe('skill documents', () => {
    for (const language of ['en', 'ru'] as const) {
        it(`ships every procedure document in ${language}`, async () => {
            for (const file of SKILL_DOCUMENTS) {
                const text = await loadSkillDocument(file, language);
                expect(text.trim().length).toBeGreaterThan(0);
            }
        });

        it(`serves SKILL.md as the entry point in ${language}`, async () => {
            const text = await loadSkillDocument('SKILL.md', language);
            expect(text).toMatch(/^---\nname: revdeck\n/);
        });
    }

    it('rejects a file outside the procedure set', async () => {
        await expect(loadSkillDocument('../package.json', 'en')).rejects.toThrow(/неизвестный документ skill|unknown skill document/);
    });
});
