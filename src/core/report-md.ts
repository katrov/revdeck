import type { Locale } from './locale.js';
import { plural } from './locale.js';
import type { ReviewView } from '../daemon/view.js';
import type { Finding, Level } from './types.js';
import { splitCoverage } from './lens-ledger.js';

/**
 * Markdown-отчёт локального ревью: единственный артефакт шота.
 * Собирается из того же ReviewView, что получает UI, поэтому файл и интерфейс
 * не расходятся. Публикации в платформу здесь нет и быть не может.
 */
export interface LocalReportOptions {
    language?: Locale;
}

const LEVEL_ORDER: readonly Level[] = ['blocker', 'major', 'minor', 'question'];

const LEVEL_LABELS: Record<Level, { ru: string; en: string }> = {
    blocker: { ru: '🟥 blocker', en: '🟥 blocker' },
    major: { ru: '🟧 major', en: '🟧 major' },
    minor: { ru: '🟨 minor', en: '🟨 minor' },
    question: { ru: '🟦 question', en: '🟦 question' },
};

function sectionLines(title: string, items: string[] | undefined): string[] {
    const list = (items ?? []).map((item) => item.trim()).filter(Boolean);
    if (!list.length) return [];
    return ['', `### ${title}`, ...list.map((item) => `- ${item}`)];
}

export function renderLocalReport(view: ReviewView, options: LocalReportOptions = {}): string {
    const language: Locale = options.language ?? 'en';
    const t = (ru: string, en: string): string => (language === 'ru' ? ru : en);
    const local = view.info.local;
    const branch = local?.branch ?? view.info.sourceBranch;
    const base = local?.base ?? view.info.targetBranch;
    const files = view.files.length;
    const filesWord = plural(files, 'файл', 'файла', 'файлов', 'file', 'files');
    const lines: string[] = [];

    lines.push(`# ${t(`Ревью ветки \`${branch}\``, `Review of branch \`${branch}\``)}`);
    lines.push('');
    lines.push(`- ${t('Ветка', 'Branch')}: \`${branch}\``);
    lines.push(`- ${t('База', 'Base')}: \`${base}\` (merge-base \`${view.info.commit.base.slice(0, 12)}\`)`);
    lines.push(`- ${t('Head', 'Head')}: \`${view.info.commit.head.slice(0, 12)}\``);
    lines.push(`- ${t('Изменено', 'Changed')}: ${files} ${filesWord}, +${view.stats.additions} −${view.stats.deletions}`);
    if (local && local.dirty > 0) {
        lines.push(
            `- ${t(
                `Незакоммиченные изменения: ${local.dirty} (в diff не входят)`,
                `Uncommitted changes: ${local.dirty} (not part of the diff)`,
            )}`,
        );
    }
    lines.push(`- ${t('Платформа: не используется, замечания не опубликованы', 'Platform: not used, findings are not published')}`);
    lines.push('');

    const summary = view.summary;
    lines.push(`## ${t('Выжимка', 'Summary')}`);
    if (!summary) {
        lines.push('');
        lines.push(t('Выжимка не записана.', 'No summary was written.'));
    } else {
        const title = summary.title.trim();
        const scope = summary.scope.trim();
        lines.push('');
        if (title) lines.push(`**${title}**${scope ? ` · \`${scope}\`` : ''}`);
        else if (scope) lines.push(`\`${scope}\``);
        if (summary.summary.trim()) lines.push('', summary.summary.trim());
        if (summary.assessment?.trim()) lines.push('', `### ${t('Оценка решения', 'Solution assessment')}`, summary.assessment.trim());
        lines.push(...sectionLines(t('Что изменено', 'What changed'), summary.changes));
        lines.push(...sectionLines(t('На что смотреть', 'What to focus on'), summary.focus));
        const checked = splitCoverage(summary.coverage);
        lines.push(...sectionLines(t('Что проверено', 'What was checked'), checked.coverage));
        lines.push(...sectionLines(t('Тесты и сценарии', 'Tests and scenarios'), checked.tests));
        lines.push(...sectionLines(t('Линзы', 'Lenses'), checked.lens));
        lines.push(...sectionLines(t('Что не проверено', 'Not checked'), summary.unknowns));
        lines.push(...sectionLines(t('Уже сказано в тредах', 'Already covered'), summary.duplicates));
        lines.push(...sectionLines(t('Кандидаты в правила', 'Rule candidates'), summary.ruleCandidates));
    }
    lines.push('');

    lines.push(`## ${t('Замечания', 'Findings')}`);
    const active = view.findings.filter((finding) => finding.status !== 'rejected');
    if (!active.length) {
        lines.push('');
        lines.push(t('Замечаний нет.', 'No findings.'));
    } else {
        for (const level of LEVEL_ORDER) {
            const group = active.filter((finding) => finding.level === level);
            if (!group.length) continue;
            lines.push('', `### ${LEVEL_LABELS[level][language]}`);
            for (const finding of group) lines.push(...findingLines(finding, language));
        }
    }
    lines.push('');

    lines.push(`## ${t('Ограничения', 'Limitations')}`);
    lines.push('');
    lines.push(
        `- ${t(
            'Треды, реакции, CI-checks, approvals и merge-статус платформы недоступны: это локальный diff.',
            'Platform threads, reactions, CI checks, approvals and merge status are unavailable: this is a local diff.',
        )}`,
    );
    lines.push(
        `- ${t(
            'Замечания не публиковались в GitLab/GitHub. Отчёт — единственный артефакт ревью.',
            'Findings were not published to GitLab/GitHub. The report is the only review artifact.',
        )}`,
    );
    if (view.threads.length === 0) {
        lines.push(`- ${t('Обсуждений в платформе нет: сравнивать замечания не с чем.', 'There are no platform discussions to compare findings against.')}`);
    }
    lines.push('');

    return lines.join('\n').trimEnd() + '\n';
}

function findingLines(finding: Finding, language: Locale): string[] {
    const where = finding.line === null ? `\`${finding.file}\`` : `\`${finding.file}:${finding.line}\``;
    const heading = `- ${where} — **${finding.title.trim() || finding.id}**`;
    const meta: string[] = [];
    if (finding.status !== 'draft') meta.push(finding.status);
    if (finding.rule) meta.push(`${language === 'ru' ? 'правило' : 'rule'}: ${finding.rule}`);
    const lines = [meta.length ? `${heading} · ${meta.join(' · ')}` : heading];
    const body = finding.body.trim() || finding.comment.trim();
    if (body) {
        for (const line of body.split('\n')) lines.push(`  ${line}`);
    }
    if (finding.agentNote?.trim()) {
        lines.push(`  > ${language === 'ru' ? 'для агента' : 'for the agent'}: ${finding.agentNote.trim()}`);
    }
    return lines;
}
