import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '../src/core/locale.js';
import { runEject } from '../src/cli/eject.js';
import { runInit } from '../src/cli/init.js';

let root: string;

beforeEach(async () => {
    setLocale('ru');
    root = await mkdtemp(path.join(tmpdir(), 'revdeck-eject-'));
    await mkdir(path.join(root, '.git'), { recursive: true });
});

async function seed(): Promise<void> {
    await writeFile(path.join(root, '.revdeck.yml'), 'version: 1\n');
    await writeFile(path.join(root, '.gitignore'), 'node_modules/\n.revdeck/\n');
    await mkdir(path.join(root, '.agents', 'skills', 'revdeck', 'agents'), { recursive: true });
    await writeFile(path.join(root, '.agents', 'skills', 'revdeck', 'SKILL.md'), '---\nname: revdeck\n---\n');
    await mkdir(path.join(root, '.claude', 'commands'), { recursive: true });
    await writeFile(path.join(root, '.claude', 'commands', 'revdeck.md'), 'Run revdeck context.\n');
    await mkdir(path.join(root, '.github', 'prompts'), { recursive: true });
    await writeFile(path.join(root, '.github', 'prompts', 'revdeck.prompt.md'), 'This is a user prompt without the tool name.\n');
    await writeFile(
        path.join(root, '.mcp.json'),
        JSON.stringify({ mcpServers: { revdeck: { command: 'npx' }, other: { command: 'other' } }, keep: true }, null, 2),
    );
    await mkdir(path.join(root, '.revdeck'), { recursive: true });
    await writeFile(path.join(root, '.revdeck', 'state.json'), '{}');
}

describe('revdeck init', () => {
    const options = { force: false, adapters: ['claude'], noService: true, locale: 'en' as const, outputLanguage: 'en' as const };

    it('writes the config and MCP entry without copying skill files into the project', async () => {
        await runInit(root, options);

        expect(existsSync(path.join(root, '.revdeck.yml'))).toBe(true);
        const mcp = JSON.parse(await readFile(path.join(root, '.mcp.json'), 'utf8')) as {
            mcpServers: { revdeck: { command: string; args: string[]; env: Record<string, string> } };
        };
        expect(mcp.mcpServers.revdeck).toMatchObject({ command: 'npx', args: ['-y', 'revdeck', 'mcp'], env: { REVDECK_LANG: 'en' } });
        expect(existsSync(path.join(root, '.agents', 'skills', 'revdeck'))).toBe(false);
        expect(existsSync(path.join(root, '.claude', 'skills', 'revdeck'))).toBe(false);
        expect(existsSync(path.join(root, '.claude', 'commands', 'revdeck.md'))).toBe(false);

        const ignore = await readFile(path.join(root, '.gitignore'), 'utf8');
        expect(ignore).toContain('.revdeck/\n');
        expect(ignore).toContain('.revdeck.local.yml\n');
    });

    it('writes the cursor MCP config and no command file', async () => {
        await runInit(root, { ...options, adapters: ['cursor'] });

        expect(existsSync(path.join(root, '.cursor', 'mcp.json'))).toBe(true);
        expect(existsSync(path.join(root, '.cursor', 'commands', 'revdeck.md'))).toBe(false);
    });

    it('keeps foreign MCP servers, foreign keys and the existing revdeck env', async () => {
        await writeFile(
            path.join(root, '.mcp.json'),
            JSON.stringify(
                {
                    mcpServers: {
                        revdeck: { command: 'npx', args: ['old'], env: { REVDECK_LANG: 'ru', EXTRA: '1' } },
                        other: { command: 'other' },
                    },
                    keep: true,
                },
                null,
                2,
            ),
        );

        await runInit(root, options);

        const mcp = JSON.parse(await readFile(path.join(root, '.mcp.json'), 'utf8')) as {
            keep: boolean;
            mcpServers: Record<string, { env?: Record<string, string> }>;
        };
        expect(mcp.keep).toBe(true);
        expect(mcp.mcpServers.other).toEqual({ command: 'other' });
        expect(mcp.mcpServers.revdeck?.env).toEqual({ REVDECK_LANG: 'en', EXTRA: '1' });
    });

    it('writes gitlab as the default provider when the remote is not recognized', async () => {
        await runInit(root, options);

        const config = await readFile(path.join(root, '.revdeck.yml'), 'utf8');
        expect(config).toContain('provider:\n  type: gitlab\n');
    });

    it('honours an explicit provider', async () => {
        await runInit(root, { ...options, provider: 'github' });

        const config = await readFile(path.join(root, '.revdeck.yml'), 'utf8');
        expect(config).toContain('provider:\n  type: github\n');
    });

    it('leaves an existing config alone without --force', async () => {
        await writeFile(path.join(root, '.revdeck.yml'), 'version: 1\noutput:\n  language: ru\n');

        await runInit(root, options);

        expect(await readFile(path.join(root, '.revdeck.yml'), 'utf8')).toBe('version: 1\noutput:\n  language: ru\n');
    });
});

describe('revdeck eject', () => {
    it('removes only revdeck-owned artifacts and keeps foreign files', async () => {
        await seed();
        await runEject(root, { yes: true });

        expect(existsSync(path.join(root, '.revdeck.yml'))).toBe(false);
        expect(existsSync(path.join(root, '.agents', 'skills', 'revdeck'))).toBe(false);
        expect(existsSync(path.join(root, '.claude', 'commands', 'revdeck.md'))).toBe(false);
        expect(existsSync(path.join(root, '.revdeck'))).toBe(false);
        expect(existsSync(path.join(root, '.github', 'prompts', 'revdeck.prompt.md'))).toBe(true);

        const mcp = JSON.parse(await readFile(path.join(root, '.mcp.json'), 'utf8')) as { mcpServers: Record<string, unknown>; keep: boolean };
        expect(mcp.keep).toBe(true);
        expect(mcp.mcpServers.other).toEqual({ command: 'other' });
        expect(mcp.mcpServers.revdeck).toBeUndefined();
        expect(await readFile(path.join(root, '.gitignore'), 'utf8')).toBe('node_modules/\n');
    });

    it('removes a .claude skill symlink without touching its target', async () => {
        await seed();
        await mkdir(path.join(root, '.claude', 'skills'), { recursive: true });
        await symlink('../../.agents/skills/revdeck', path.join(root, '.claude', 'skills', 'revdeck'));

        await runEject(root, { yes: true, keepConfig: true });

        expect(existsSync(path.join(root, '.claude', 'skills', 'revdeck'))).toBe(false);
        expect(existsSync(path.join(root, '.revdeck.yml'))).toBe(true);
    });

    it('only prints the plan without --yes', async () => {
        await seed();
        await runEject(root, { yes: false });

        expect(existsSync(path.join(root, '.revdeck.yml'))).toBe(true);
        expect(existsSync(path.join(root, '.agents', 'skills', 'revdeck'))).toBe(true);
        expect(existsSync(path.join(root, '.mcp.json'))).toBe(true);
    });
});
