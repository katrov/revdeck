import { run } from './exec.js';
import type { Platform } from './types.js';

export interface RemoteInfo {
    host: string;
    project: string;
    platform: Platform | null;
    url: string;
}

const SSH_SCP = /^(?:ssh:\/\/)?(?:[^@/]+@)?([^:/]+)(?::(\d+))?[:/](.+?)(?:\.git)?\/?$/;

/** Разбирает git remote в хост/проект. Понимает scp-подобный и URL-виды. */
export function parseRemote(url: string): RemoteInfo | null {
    const value = url.trim();
    if (!value) return null;
    let host = '';
    let projectPath = '';
    const http = /^(?:https?|git|ssh):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(value);
    if (http) {
        host = http[1]!;
        projectPath = http[2]!;
    } else {
        const scp = SSH_SCP.exec(value);
        if (!scp) return null;
        host = scp[1]!;
        projectPath = scp[3]!;
    }
    projectPath = projectPath.replace(/\/+$/, '').replace(/\.git$/, '');
    if (!host || !projectPath || !projectPath.includes('/')) return null;
    return { host, project: projectPath, platform: detectPlatform(host), url: value };
}

export function detectPlatform(host: string): Platform | null {
    const lower = host.toLowerCase();
    if (lower === 'github.com' || lower.endsWith('.github.com') || lower.includes('github')) return 'github';
    if (lower === 'gitlab.com' || lower.endsWith('.gitlab.com') || lower.includes('gitlab')) return 'gitlab';
    return null;
}

export async function gitRemote(root: string, remote = 'origin'): Promise<RemoteInfo | null> {
    try {
        const { stdout } = await run('git', ['config', '--get', `remote.${remote}.url`], { cwd: root, timeoutMs: 10_000 });
        return parseRemote(stdout.trim());
    } catch {
        return null;
    }
}

export async function remoteNames(root: string): Promise<string[]> {
    try {
        const { stdout } = await run('git', ['remote'], { cwd: root, timeoutMs: 10_000 });
        return stdout.split('\n').map((item) => item.trim()).filter(Boolean);
    } catch {
        return [];
    }
}

export async function currentBranch(root: string): Promise<string> {
    try {
        const { stdout } = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, timeoutMs: 10_000 });
        return stdout.trim();
    } catch {
        return '';
    }
}

export async function headSha(root: string): Promise<string> {
    try {
        const { stdout } = await run('git', ['rev-parse', 'HEAD'], { cwd: root, timeoutMs: 10_000 });
        return stdout.trim();
    } catch {
        return '';
    }
}

/** Ветка по умолчанию из origin/HEAD, иначе первая из существующих. */
export async function defaultBranch(root: string): Promise<string> {
    try {
        const { stdout } = await run('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: root, timeoutMs: 10_000 });
        const name = stdout.trim().replace(/^origin\//, '');
        if (name) return name;
    } catch {
        // fallthrough
    }
    for (const candidate of ['develop', 'main', 'master']) {
        try {
            await run('git', ['rev-parse', '--verify', candidate], { cwd: root, timeoutMs: 10_000 });
            return candidate;
        } catch {
            // next
        }
    }
    return 'main';
}

export interface LocalBaseResolution {
    /** База, как она выбрана: origin/main, develop или явный --base. */
    base: string;
    /** Merge-base базы и HEAD: снимок начинается отсюда. */
    baseSha: string;
    headSha: string;
    branch: string;
    detached: boolean;
    /** Файлов с незакоммиченными изменениями; в diff они не входят. */
    dirty: number;
    warnings: string[];
}

async function resolveRef(root: string, ref: string): Promise<string | null> {
    try {
        const { stdout } = await run('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], {
            cwd: root,
            timeoutMs: 10_000,
        });
        return stdout.trim() || null;
    } catch {
        return null;
    }
}

/** Сколько файлов изменено в рабочей копии (staged + unstaged + untracked). */
export async function dirtyFiles(root: string): Promise<number> {
    try {
        const { stdout } = await run('git', ['status', '--porcelain'], { cwd: root, timeoutMs: 10_000 });
        return stdout.split('\n').filter((line) => line.trim()).length;
    } catch {
        return 0;
    }
}

/** Автор рабочей копии для синтетического ReviewInfo локального ревью. */
export async function gitAuthor(root: string): Promise<string> {
    for (const key of ['user.name', 'user.email']) {
        try {
            const { stdout } = await run('git', ['config', '--get', key], { cwd: root, timeoutMs: 10_000 });
            const value = stdout.trim();
            if (value) return value;
        } catch {
            // следующий ключ
        }
    }
    return '';
}

/** Последние коммиты диапазона: short sha и subject. */
export async function gitLog(root: string, range: string, limit = 30): Promise<{ sha: string; subject: string }[]> {
    try {
        const { stdout } = await run('git', ['log', '--no-color', '--format=%h%x09%s', '-n', String(limit), range], {
            cwd: root,
            timeoutMs: 15_000,
        });
        return stdout
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
                const tab = line.indexOf('\t');
                return tab < 0 ? { sha: line, subject: '' } : { sha: line.slice(0, tab), subject: line.slice(tab + 1) };
            });
    } catch {
        return [];
    }
}

/**
 * База для локального ревью: --base → provider.base → origin/HEAD → develop/main/master.
 * Предпочитается remote-tracking ветка: локальный main может быть устаревшим или
 * содержать свои коммиты. Незакоммиченные изменения в diff не попадают.
 */
export async function localBase(root: string, explicit?: string, configured?: string): Promise<LocalBaseResolution> {
    const headSha = await commitOf(root, 'HEAD');
    if (!headSha) throw new Error('git HEAD is not resolved: not a git repository?');
    const branchRaw = await currentBranch(root);
    const detached = !branchRaw || branchRaw === 'HEAD';
    const branch = detached ? `detached-${headSha.slice(0, 8)}` : branchRaw;
    const warnings: string[] = [];
    const fallback = await defaultBranch(root);
    const remoteFallback = `origin/${fallback}`;
    const candidates: string[] = [];
    if (explicit) candidates.push(explicit);
    if (configured) candidates.push(configured);
    candidates.push(remoteFallback, fallback, 'origin/HEAD');
    let base: string | null = null;
    for (const candidate of candidates) {
        if (await resolveRef(root, candidate)) {
            base = candidate;
            break;
        }
    }
    if (!base) {
        throw new Error(
            `no base branch found: tried ${candidates.join(', ')}. Pass --base <ref> or set provider.base in .revdeck.yml`,
        );
    }
    if (explicit && explicit !== base) {
        throw new Error(`base branch ${explicit} does not exist in this repository`);
    }
    if (configured && !explicit && configured !== base) {
        warnings.push(`provider.base ${configured} not found: using ${base}`);
    }
    if (base === fallback && !(await resolveRef(root, remoteFallback))) {
        warnings.push(`${remoteFallback} not found: comparing against the local ${fallback}`);
    }
    const baseSha = await mergeBase(root, base, 'HEAD');
    if (!baseSha) throw new Error(`no merge-base between ${base} and HEAD: unrelated histories`);
    const dirty = await dirtyFiles(root);
    if (detached) warnings.push('detached HEAD: the review is keyed by the commit, not a branch');
    return { base, baseSha, headSha, branch, detached, dirty, warnings };
}

/** Merge-base двух коммитов; пустая строка, если общей истории нет. */
export async function mergeBase(root: string, a: string, b: string): Promise<string> {
    try {
        const { stdout } = await run('git', ['merge-base', a, b], { cwd: root, timeoutMs: 30_000 });
        return stdout.trim();
    } catch {
        return '';
    }
}

/** Diff локальной ветки относительно базы; для ревью без платформы. */
export async function localDiff(root: string, base: string): Promise<string> {
    const { stdout } = await run('git', ['diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', `${base}...HEAD`], {
        cwd: root,
        timeoutMs: 60_000,
        maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
}

export async function isCleanWorktree(root: string): Promise<boolean> {
    try {
        const { stdout } = await run('git', ['status', '--porcelain'], { cwd: root, timeoutMs: 10_000 });
        return stdout.trim() === '';
    } catch {
        return false;
    }
}

export async function commitOf(root: string, ref: string): Promise<string> {
    try {
        const { stdout } = await run('git', ['rev-parse', ref], { cwd: root, timeoutMs: 10_000 });
        return stdout.trim();
    } catch {
        return '';
    }
}
