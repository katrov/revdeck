import { describe, expect, it } from 'vitest';
import { headTailLines } from '../src/core/clip.js';

describe('headTailLines', () => {
    it('keeps a short output unchanged', () => {
        expect(headTailLines('a\nb\nc', 12)).toEqual(['a', 'b', 'c']);
    });

    it('keeps the beginning and the end of a long output', () => {
        const text = Array.from({ length: 40 }, (_, index) => `line ${index}`).join('\n');
        const lines = headTailLines(text, 12);
        expect(lines).toHaveLength(12);
        expect(lines[0]).toBe('line 0');
        expect(lines).toContain('…');
        expect(lines.at(-1)).toBe('line 39');
        expect(lines).not.toContain('line 20');
    });
});
