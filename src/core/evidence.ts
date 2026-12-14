import { createHash } from 'node:crypto';
import type { CheckRun, ReviewSummary } from './types.js';
import { tr } from './locale.js';
import { splitCoverage } from './lens-ledger.js';

/**
 * «Паспорт ревью»: переносимый артефакт о том, как ревью было проведено.
 *
 * Это не отчёт о качестве кода, а доказательство процесса: по каким документам
 * и секциям шла оценка (с хэшами), какие проверки реально выполнялись на каком
 * коммите, какие замечания получили решение человека и что было опубликовано.
 * Модель и харнесс агента в v1 не фиксируются — это прямо указано в артефакте,
 * чтобы не выдавать отсутствие данных за доказательство.
 */
export interface EvidenceDocument {
    path: string;
    sections: string[];
    bytes: number;
    /** sha256 выдержки: видно, что документ не менялся между ревью. */
    hash: string;
    truncated: boolean;
}

export interface EvidenceReview {
    id: string;
    platform: string;
    host: string;
    project: string;
    number: number;
    title: string;
    author: string;
    state: string;
    webUrl: string;
    sourceBranch: string;
    targetBranch: string;
    baseSha: string;
    headSha: string;
    mergeState: string;
    syncedAt: string;
}

export interface EvidenceFinding {
    id: string;
    level: string;
    file: string;
    line: number | null;
    title: string;
    rule: string;
    status: string;
    decision: string;
    note: string;
}

export interface EvidencePayload {
    version: 1;
    generatedAt: string;
    review: EvidenceReview;
    summary: ReviewSummary | null;
    rules: { configPath: string | null; documents: EvidenceDocument[]; warnings: string[] };
    checks: {
        planned: { id: string; name: string; argv: string[]; matched: boolean; consent: boolean }[];
        runs: CheckRun[];
    };
    findings: EvidenceFinding[];
    decisions: { accepted: number; rejected: number; discussed: number; pending: number };
    publish: { findings: number; notes: number; replies: number };
    timeline: { at: string; actor: string; type: string }[];
    /** Что артефакт заведомо не доказывает: одинаково в md и json. */
    limitations: string[];
}

export function documentHash(excerpt: string): string {
    return createHash('sha256').update(excerpt).digest('hex').slice(0, 16);
}

const YES = (): string => tr('да', 'yes');
const NO = (): string => tr('нет', 'no');

function list(items: string[] | undefined): string {
    return items?.length ? items.map((item) => `- ${item}`).join('\n') : '—';
}

/** Экранирует разделитель Markdown-таблицы: путь или секция могут его содержать. */
function cell(value: string): string {
    return value.replace(/\|/g, '\\|');
}

/** Markdown-версия паспорта; метки берутся из текущей локали. */
export function renderEvidenceMarkdown(payload: EvidencePayload): string {
    const { review, summary, rules, checks, findings, decisions, publish, timeline } = payload;
    const lines: string[] = [];
    lines.push(`# ${tr('Паспорт ревью', 'Review evidence')} ${review.project}#${review.number}: ${review.title}`);
    lines.push('');
    lines.push(review.webUrl);
    lines.push('');
    lines.push(`- ${tr('платформа', 'platform')}: \`${review.platform}:${review.host}/${review.project}\``);
    lines.push(`- ${tr('автор', 'author')}: ${review.author} · ${tr('состояние', 'state')}: ${review.state}`);
    lines.push(`- ${tr('ветки', 'branches')}: \`${review.sourceBranch}\` → \`${review.targetBranch || '?'}\` · ${tr('мерж', 'merge')}: ${review.mergeState || '?'}`);
    lines.push(`- ${tr('снимок', 'snapshot')}: \`${review.baseSha.slice(0, 12) || '?'}\` → \`${review.headSha.slice(0, 12) || '?'}\` · ${review.syncedAt}`);
    lines.push(`- ${tr('сгенерирован', 'generated')}: ${payload.generatedAt} · revdeck evidence v${payload.version}`);
    lines.push('');

    lines.push(`## ${tr('Что проверено', 'What was checked')}`);
    if (!summary) {
        lines.push(tr('> Выжимка не записана: покрытие и неизвестные отсутствуют.', '> No summary recorded: coverage and unknowns are missing.'));
    } else {
        if (summary.scope) lines.push(`${tr('Область', 'Scope')}: ${summary.scope}`);
        if (summary.summary) lines.push('', summary.summary);
        if (summary.assessment) {
            lines.push('', `### ${tr('Оценка решения', 'Solution assessment')}`, summary.assessment);
        }
        const checked = splitCoverage(summary.coverage);
        const notRecorded = (): string => (checked.tests.length || checked.lens.length ? '—' : tr('не записано', 'not recorded'));
        lines.push('', `${tr('Покрытие', 'Coverage')}:`);
        lines.push(checked.coverage.length ? list(checked.coverage) : notRecorded());
        if (checked.tests.length) {
            lines.push('', `${tr('Тесты и сценарии', 'Tests and scenarios')}:`);
            lines.push(list(checked.tests));
        }
        if (checked.lens.length) {
            lines.push('', `${tr('Линзы', 'Lenses')}:`);
            lines.push(list(checked.lens));
        }
        lines.push('', `${tr('Не проверено', 'Not checked')}:`);
        lines.push(summary.unknowns?.length ? list(summary.unknowns) : '—');
        if (summary.duplicates?.length) {
            lines.push('', `${tr('Пропущенные дубли', 'Skipped duplicates')}:`);
            lines.push(list(summary.duplicates));
        }
        if (summary.ruleCandidates?.length) {
            lines.push('', `${tr('Кандидаты в правила', 'Rule candidates')}:`);
            lines.push(list(summary.ruleCandidates));
        }
    }
    lines.push('');

    lines.push(`## ${tr('Правила', 'Rules')}`);
    lines.push(`${tr('конфиг', 'config')}: \`${rules.configPath ?? '—'}\``);
    if (!rules.documents.length) {
        lines.push(tr('> Ни один документ правил не выбран: оценка не опиралась на правила репозитория.', '> No rule document was selected: the review did not rely on repository rules.'));
    } else {
        lines.push('');
        lines.push(`| ${tr('документ', 'document')} | ${tr('секции', 'sections')} | ${tr('байт', 'bytes')} | sha256 |`);
        lines.push('|---|---|---|---|');
        for (const doc of rules.documents) {
            lines.push(
                `| \`${cell(doc.path)}\`${doc.truncated ? ` (${tr('обрезан', 'truncated')})` : ''} | ${cell(doc.sections.join(', ')) || '—'} | ${doc.bytes} | \`${doc.hash}\` |`,
            );
        }
    }
    if (rules.warnings.length) {
        lines.push('', `${tr('Предупреждения', 'Warnings')}:`);
        lines.push(list(rules.warnings));
    }
    lines.push('');

    lines.push(`## ${tr('Проверки', 'Checks')}`);
    if (!checks.planned.length) {
        lines.push(tr('Проверки в конфиге не объявлены.', 'No checks are configured.'));
    } else {
        for (const check of checks.planned) {
            lines.push(`- \`${check.id}\`: \`${check.argv.join(' ')}\` · ${tr('относится к diff', 'matched by diff')}: ${check.matched ? YES() : NO()}`);
        }
    }
    lines.push('');
    if (!checks.runs.length) {
        lines.push(tr('> Фактических прогонов нет: типы и тесты не проверены.', '> No check runs recorded: types and tests are not verified.'));
    } else {
        for (const run of checks.runs) {
            const current = payload.review.headSha !== '' && run.commitSha === payload.review.headSha;
            const exit = run.exitCode === null ? '' : ` (exit ${run.exitCode})`;
            lines.push(
                `- \`${run.checkId}\`: ${run.status}${exit} · ${run.startedAt} · ${current ? tr('актуальный коммит', 'current commit') : `${tr('коммит', 'commit')} ${run.commitSha.slice(0, 12) || '?'}`} · ${Math.round(run.durationMs)}ms`,
            );
        }
    }
    lines.push('');

    lines.push(`## ${tr('Замечания', 'Findings')} (${findings.length})`);
    if (!findings.length) lines.push('—');
    for (const finding of findings) {
        const decision = finding.decision ? ` · ${finding.decision}` : '';
        const rule = finding.rule ? ` · ${tr('правило', 'rule')}: ${finding.rule}` : '';
        lines.push(`- **${finding.level}** ${finding.file}:${finding.line ?? '—'} — ${finding.title} · ${finding.status}${decision}${rule}`);
    }
    lines.push('');

    lines.push(`## ${tr('Решения человека', 'Human decisions')}`);
    lines.push(
        `${tr('принято', 'accepted')}: ${decisions.accepted} · ${tr('отклонено', 'rejected')}: ${decisions.rejected} · ${tr('на обсуждении', 'discussed')}: ${decisions.discussed} · ${tr('ожидает', 'pending')}: ${decisions.pending}`,
    );
    lines.push('');

    lines.push(`## ${tr('Публикация', 'Publication')}`);
    lines.push(
        `${tr('замечаний', 'findings')}: ${publish.findings} · ${tr('комментариев', 'notes')}: ${publish.notes} · ${tr('ответов', 'replies')}: ${publish.replies}`,
    );
    lines.push('');

    lines.push(`## ${tr('Таймлайн', 'Timeline')}`);
    if (!timeline.length) lines.push('—');
    for (const event of timeline) lines.push(`- ${event.at} · ${event.actor} · ${event.type}`);
    lines.push('');

    lines.push(`## ${tr('Ограничения артефакта', 'Artifact limits')}`);
    for (const item of payload.limitations) lines.push(`- ${item}`);
    return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}
