import net from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHttpServer, type HttpHandle } from '../src/daemon/http.js';
import type { ReviewService } from '../src/daemon/service.js';

let dir = '';
let handle: HttpHandle | null = null;

afterEach(async () => {
    await handle?.close();
    handle = null;
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = '';
});

async function start(): Promise<HttpHandle> {
    dir = await mkdtemp(path.join(tmpdir(), 'revdeck-keepalive-'));
    await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>app</title>');
    handle = await startHttpServer({
        service: {} as unknown as ReviewService,
        token: 'human-token',
        uiDir: dir,
        version: '9.9.9',
    });
    return handle;
}

/** Один запрос/ответ по уже открытому соединению; возвращает строку статуса. */
function exchange(socket: net.Socket, port: number): Promise<string> {
    return new Promise((resolve, reject) => {
        let buffer = Buffer.alloc(0);
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error('the server did not answer on the reused connection'));
        }, 2_000);
        function cleanup(): void {
            clearTimeout(timer);
            socket.off('data', onData);
            socket.off('close', onClose);
        }
        function onClose(): void {
            cleanup();
            reject(new Error('the server closed the idle connection'));
        }
        function onData(chunk: Buffer): void {
            buffer = Buffer.concat([buffer, chunk]);
            const separator = buffer.indexOf('\r\n\r\n');
            if (separator === -1) return;
            const head = buffer.subarray(0, separator).toString();
            const length = Number(/content-length:\s*(\d+)/i.exec(head)?.[1] ?? 0);
            if (buffer.length < separator + 4 + length) return;
            cleanup();
            resolve(head.split('\r\n')[0] ?? '');
        }
        socket.on('data', onData);
        socket.on('close', onClose);
        socket.write(`GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`);
    });
}

describe('browser keep-alive', () => {
    it('keeps an idle connection usable past the five-second Node default', async () => {
        const server = await start();
        const socket = net.connect(server.port, '127.0.0.1');
        socket.on('error', () => {
            // обрыв проверяется через ожидания выше, а не через необработанное исключение
        });
        await new Promise<void>((resolve, reject) => {
            socket.once('connect', () => resolve());
            socket.once('error', reject);
        });
        expect(await exchange(socket, server.port)).toContain('HTTP/1.1');
        // Node закрывает простаивающее соединение через пять секунд: именно этот
        // момент браузер умудряется переиспользовать и получает сетевой обрыв.
        await new Promise((resolve) => setTimeout(resolve, 5_500));
        expect(await exchange(socket, server.port)).toContain('HTTP/1.1');
        socket.destroy();
    }, 15_000);
});
