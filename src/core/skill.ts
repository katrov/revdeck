import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { packageRoot } from './paths.js';
import { tr, type Locale } from './locale.js';

/** Документы процедуры (skill), которые поставляет пакет revdeck. */
export const SKILL_DOCUMENTS = [
    'SKILL.md',
    'Review.md',
    'Feedback.md',
    'Feature.md',
    'Criteria.md',
    'Rules.md',
    'Sources.md',
    'LanguageRules.md',
] as const;

export type SkillDocument = (typeof SKILL_DOCUMENTS)[number];

export function isSkillDocument(value: unknown): value is SkillDocument {
    return typeof value === 'string' && (SKILL_DOCUMENTS as readonly string[]).includes(value);
}

/** Каталог процедур внутри npm-пакета: MCP читает его, поэтому файлы проекта не нужны. */
export function skillSourceDir(language: Locale, root = packageRoot()): string {
    return path.join(root, 'skills', 'revdeck', language);
}

/**
 * Документ skill из пакета revdeck. Имя проверяется по белому списку, чтобы
 * инструмент не мог выйти за каталог процедур.
 */
export async function loadSkillDocument(file: string, language: Locale, root = packageRoot()): Promise<string> {
    if (!isSkillDocument(file)) {
        throw new Error(
            tr(
                `неизвестный документ skill: ${file} (допустимо: ${SKILL_DOCUMENTS.join(', ')})`,
                `unknown skill document: ${file} (allowed: ${SKILL_DOCUMENTS.join(', ')})`,
            ),
        );
    }
    return readFile(path.join(skillSourceDir(language, root), file), 'utf8');
}
