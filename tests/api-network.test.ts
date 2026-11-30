import { describe, expect, it } from 'vitest';
import { DaemonUnavailableError, probeDaemonHealth, requestWithRecovery, TransientNetworkError, type DaemonProbe } from '../ui/src/lib/daemon-request.js';

function json(status = 200): Response {
    return new Response('{}', { status });
}

const init: RequestInit = { method: 'GET', credentials: 'same-origin' };

/** Запрос, который падает на сетевом уровне, — так браузер сообщает об обрыве. */
function offline(): Promise<Response> {
    return Promise.reject(new TypeError('fetch failed'));
}

/** Попытка, которая всегда падает на сетевом уровне, с подсчётом вызовов. */
function failing(): { calls: number; attempt: () => Promise<Response> } {
    const state = {
        calls: 0,
        attempt: () => {
            state.calls += 1;
            return offline();
        },
    };
    return state;
}

describe('probeDaemonHealth', () => {
    it('reports ok on a live daemon and never retries a real answer', async () => {
        let calls = 0;
        const probe = await probeDaemonHealth(() => {
            calls += 1;
            return Promise.resolve(json(200));
        });
        expect(probe).toBe('ok');
        expect(calls).toBe(1);
    });

    it('distinguishes a broken session from a dead daemon', async () => {
        expect(await probeDaemonHealth(() => Promise.resolve(json(401)))).toBe('expired');
        expect(await probeDaemonHealth(() => Promise.resolve(json(503)))).toBe('offline');
    });

    it('retries once so a reused closed socket is not mistaken for a dead daemon', async () => {
        let calls = 0;
        const probe = await probeDaemonHealth(() => {
            calls += 1;
            return calls === 1 ? offline() : Promise.resolve(json(200));
        });
        expect(probe).toBe('ok');
        expect(calls).toBe(2);
    });

    it('reports offline only when both attempts fail', async () => {
        const state = failing();
        expect(await probeDaemonHealth(state.attempt)).toBe('offline');
        expect(state.calls).toBe(2);
    });
});

describe('requestWithRecovery', () => {
    const alive = (): Promise<DaemonProbe> => Promise.resolve('ok');
    const dead = (): Promise<DaemonProbe> => Promise.resolve('offline');

    it('retries an idempotent GET on a fresh connection', async () => {
        let calls = 0;
        const response = await requestWithRecovery({
            path: '/api/state',
            init,
            method: 'GET',
            attempt: () => {
                calls += 1;
                return calls === 1 ? offline() : Promise.resolve(json(200));
            },
            probe: dead,
        });
        expect(response.status).toBe(200);
        expect(calls).toBe(2);
    });

    it('does not repeat a mutation that may have reached the daemon', async () => {
        const state = failing();
        await expect(
            requestWithRecovery({ path: '/api/rpc', init: { ...init, method: 'POST' }, method: 'POST', attempt: state.attempt, probe: alive }),
        ).rejects.toBeInstanceOf(TransientNetworkError);
        expect(state.calls).toBe(1);
    });

    it('treats a live daemon with a broken session as a transient failure', async () => {
        await expect(
            requestWithRecovery({
                path: '/api/rpc',
                init,
                method: 'POST',
                attempt: offline,
                probe: () => Promise.resolve('expired'),
            }),
        ).rejects.toBeInstanceOf(TransientNetworkError);
    });

    it('raises the lost screen only when the daemon does not answer at all', async () => {
        const state = failing();
        await expect(requestWithRecovery({ path: '/api/state', init, method: 'GET', attempt: state.attempt, probe: dead })).rejects.toBeInstanceOf(
            DaemonUnavailableError,
        );
        expect(state.calls).toBe(2);
    });

    it('returns the first successful response without extra attempts', async () => {
        let calls = 0;
        const response = await requestWithRecovery({
            path: '/api/state',
            init,
            method: 'GET',
            attempt: () => {
                calls += 1;
                return Promise.resolve(json(200));
            },
            probe: alive,
        });
        expect(response.status).toBe(200);
        expect(calls).toBe(1);
    });
});
