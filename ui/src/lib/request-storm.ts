/**
 * Дешёвая страховка от повторения истории с зацикленным эффектом: если один путь API
 * начинают опрашивать слишком часто, в консоль уходит одно предупреждение. Сам запрос
 * не отменяется и не троттлится — это диагностика для разработчика, а не политика.
 */

/** Порог: столько обращений к одному пути внутри окна уже похоже на цикл. */
export const STORM_LIMIT = 30;
export const STORM_WINDOW_MS = 1_000;
/** Не чаще одного предупреждения на всплеск, чтобы консоль не заливало. */
export const STORM_SILENCE_MS = 10_000;

export interface RequestStormWatch {
    /** Записать обращение; true — этот путь только что перешёл порог. */
    record(path: string, now?: number): boolean;
}

export interface RequestStormOptions {
    limit?: number;
    windowMs?: number;
    silenceMs?: number;
}

export function createRequestStormWatch(options: RequestStormOptions = {}): RequestStormWatch {
    const { limit = STORM_LIMIT, windowMs = STORM_WINDOW_MS, silenceMs = STORM_SILENCE_MS } = options;
    const windows = new Map<string, { hits: number[]; warnedAt: number | null }>();
    return {
        record(path, now = Date.now()): boolean {
            const entry = windows.get(path) ?? { hits: [], warnedAt: null };
            // Старые обращения не считаются: ровный поллинг раз в десять секунд
            // порог не пробьёт, даже если идёт часами.
            entry.hits = entry.hits.filter((at) => now - at < windowMs);
            entry.hits.push(now);
            const storm = entry.hits.length > limit && (entry.warnedAt === null || now - entry.warnedAt >= silenceMs);
            if (storm) {
                entry.warnedAt = now;
                entry.hits = [];
            }
            windows.set(path, entry);
            return storm;
        },
    };
}
