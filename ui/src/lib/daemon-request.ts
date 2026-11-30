/**
 * Политика сетевых сбоев между вкладкой и демоном: что считать локальным обрывом,
 * а что — потерей демона. Отдельный модуль без браузерных типов (window, DOM),
 * чтобы правила можно было покрыть тестами рядом с серверными.
 */

/** Сеть недоступна: демон остановлен, перезапускается или сменил порт. */
export class DaemonUnavailableError extends Error {
    constructor() {
        super('revdeck daemon is unreachable');
        this.name = 'DaemonUnavailableError';
    }
}

/**
 * Запрос не дошёл, но демон отвечает: простаивающее keep-alive-соединение успело
 * закрыться, сменилась сеть, ноутбук проснулся. Это не потеря связи, поэтому
 * полноэкранная карточка для такого обрыва была бы ложной тревогой.
 */
export class TransientNetworkError extends Error {
    constructor() {
        super('revdeck daemon request was interrupted');
        this.name = 'TransientNetworkError';
    }
}

export type DaemonProbe = 'ok' | 'expired' | 'offline';

/** Один запрос /api/health; в тестах подменяется, чтобы не ходить в сеть. */
export type DaemonProbeRequest = () => Promise<Response>;

const healthProbe: DaemonProbeRequest = () => fetch('/api/health', { credentials: 'same-origin', cache: 'no-store' });

/**
 * Проба демона. Сетевой обрыв повторяется: сама проба может попасть на тот же
 * закрытый сокет, и единственная ошибка соврала бы про «offline». Ответ демона
 * окончателен — 401 и 5xx повторять незачем.
 */
export async function probeDaemonHealth(request: DaemonProbeRequest = healthProbe): Promise<DaemonProbe> {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const response = await request();
            if (response.ok) return 'ok';
            return response.status === 401 ? 'expired' : 'offline';
        } catch {
            // соединение не установилось — повтор уходит на новом сокете
        }
    }
    return 'offline';
}

export interface RecoverableRequest {
    path: string;
    init: RequestInit;
    method: 'GET' | 'POST';
    /** Одна физическая попытка; в тестах подменяется счётчиком. */
    attempt: (path: string, init: RequestInit) => Promise<Response>;
    /** Проба демона; по умолчанию — две попытки /api/health. В тестах подменяется. */
    probe?: () => Promise<DaemonProbe>;
}

/**
 * Выполняет запрос и отличает локальный обрыв от потери демона.
 *
 * Демон закрывает простаивающие соединения, а браузер держит их в пуле и может
 * переиспользовать уже закрытый сокет: тогда первый же запрос после паузы падает
 * как сетевой обрыв. GET повторяем один раз на новом соединении — он идемпотентен.
 * POST вслепую не повторяем: запрос мог дойти до демона. Вместо этого спрашиваем
 * /api/health: пока демон отвечает, это локальный обрыв, а не потеря связи.
 *
 * @throws DaemonUnavailableError если демон не отвечает вовсе
 * @throws TransientNetworkError если демон жив, а не дошло конкретное соединение
 */
export async function requestWithRecovery(options: RecoverableRequest): Promise<Response> {
    const { path, init, method, attempt } = options;
    const probe = options.probe ?? (() => probeDaemonHealth());
    try {
        return await attempt(path, init);
    } catch {
        // Сетевой уровень: ниже проверяем, потерян демон целиком или одно соединение.
    }
    if (method === 'GET') {
        try {
            return await attempt(path, init);
        } catch {
            // Новое соединение тоже не поднялось — проверяем демон целиком.
        }
    }
    if ((await probe()) === 'offline') throw new DaemonUnavailableError();
    throw new TransientNetworkError();
}
