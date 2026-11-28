import { isSensitivePath } from './risk.js';

/**
 * Партиция diff между независимыми шард-ревьюерами.
 *
 * Шард — это единица покрытия, а не ансамбль: одна часть файлов уходит одному
 * ревьюеру, другая — другому, и никто не видит чужой diff. Поэтому делить надо
 * по сцеплению (модуль, файл и его тест), а не по порядку в diff: `index % N`
 * разрывал `diff.ts` и `tests/diff.test.ts`, тип и его потребителей.
 *
 * Внутри групп файлы распределяются жадно по объёму (LPT), чувствительные
 * группы — первыми, чтобы auth и платежи не собрались в одном шарде.
 * Результат детерминирован: одинаковый вход при одинаковом N даёт одинаковые
 * шарды, иначе `rules.get` и `renderContext` посчитали бы разные наборы.
 */
export const MAX_SHARDS = 32;

/** Сравнение без ICU: партиция должна совпадать в демоне и в CLI при разной локали. */
function compareKeys(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}

export interface ShardFile {
    path: string;
    additions: number;
    deletions: number;
    status?: string;
}

export interface ShardGroup {
    key: string;
    files: ShardFile[];
    size: number;
    sensitive: boolean;
}

const TEST_DIR = /(^|\/)(tests?|__tests__|specs?)(\/|$)/i;
const TEST_NAME = /(\.(test|spec)\.[^./]+|_test\.[^./]+)$/i;

function stem(path: string): string {
    const base = path.slice(path.lastIndexOf('/') + 1);
    return base.replace(TEST_NAME, '').replace(/\.[^.]*$/, '');
}

function isTestPath(path: string): boolean {
    return TEST_NAME.test(path) || TEST_DIR.test(path.slice(0, path.lastIndexOf('/') + 1));
}

function directoryOf(path: string): string {
    const index = path.lastIndexOf('/');
    return index <= 0 ? '.' : path.slice(0, index);
}

/**
 * Группы сцепления: каталог модуля; тестовый файл прикрепляется к каталогу
 * единственного исходного файла с тем же именем. Тест без однозначной пары
 * остаётся в каталоге тестов — дробить его по одному файлу смысла нет.
 */
export function cohesionGroups(files: ShardFile[]): ShardGroup[] {
    const groups = new Map<string, ShardGroup>();
    const add = (key: string, file: ShardFile): void => {
        const group = groups.get(key) ?? { key, files: [], size: 0, sensitive: false };
        group.files.push(file);
        group.size += file.additions + file.deletions;
        group.sensitive = group.sensitive || isSensitivePath(file.path);
        groups.set(key, group);
    };
    const sources = files.filter((file) => !isTestPath(file.path));
    const byStem = new Map<string, Set<string>>();
    for (const file of sources) {
        const key = directoryOf(file.path);
        const set = byStem.get(stem(file.path)) ?? new Set<string>();
        set.add(key);
        byStem.set(stem(file.path), set);
    }

    for (const file of files) {
        if (isTestPath(file.path)) {
            const candidates = byStem.get(stem(file.path));
            if (candidates?.size === 1) {
                add([...candidates][0]!, file);
                continue;
            }
        }
        add(directoryOf(file.path), file);
    }
    return [...groups.values()];
}

/** Дробит крупнейшие группы по файлам, пока групп не станет не меньше `target`. */
function splitLargeGroups(groups: ShardGroup[], target: number): ShardGroup[] {
    const result = [...groups];
    while (result.length < target) {
        const candidates = result.filter((group) => group.files.length > 1);
        candidates.sort((left, right) => right.files.length - left.files.length || right.size - left.size || compareKeys(left.key, right.key));
        const group = candidates[0];
        if (!group) break;
        const pieces = group.files.map((file) => ({
            key: `${group.key}#${file.path}`,
            files: [file],
            size: file.additions + file.deletions,
            sensitive: isSensitivePath(file.path),
        }));
        result.splice(result.indexOf(group), 1, ...pieces);
    }
    return result;
}

/**
 * Разбивает файлы на `count` шардов. Число шардов ограничено сверху: запрос
 * `count: 1e9` с моста не должен выделять гигабайтный массив в демоне.
 */
export function partitionShards(files: ShardFile[], count: number): ShardFile[][] {
    const requested = Number.isFinite(count) ? Math.trunc(count) : 1;
    const size = Math.max(1, Math.min(requested, MAX_SHARDS, Math.max(1, files.length)));
    const buckets: ShardFile[][] = Array.from({ length: size }, () => []);
    if (buckets.length === 1) return [files];
    let groups = cohesionGroups(files);
    if (groups.length < buckets.length) groups = splitLargeGroups(groups, buckets.length);
    groups.sort(
        (left, right) =>
            Number(right.sensitive) - Number(left.sensitive) || right.size - left.size || compareKeys(left.key, right.key),
    );
    const loads = buckets.map(() => 0);
    for (const group of groups) {
        let target = 0;
        for (let index = 1; index < buckets.length; index++) {
            if (loads[index]! < loads[target]!) target = index;
        }
        buckets[target]!.push(...group.files);
        loads[target]! += group.size;
    }
    // Порядок файлов в шарде — как в diff: контекст и номера строк читаемее.
    const order = new Map(files.map((file, index) => [file.path, index]));
    for (const bucket of buckets) bucket.sort((left, right) => order.get(left.path)! - order.get(right.path)!);
    return buckets;
}

/** Пути шарда `index` (1-based) из общего набора; для scoped rules и контекста. */
export function shardPaths(files: ShardFile[], index: number, count: number): Set<string> {
    const bucket = partitionShards(files, count)[Math.max(0, Math.trunc(index) - 1)] ?? [];
    return new Set(bucket.map((file) => file.path));
}
