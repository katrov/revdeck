# Contributing to revdeck

Thanks for taking the time to contribute. revdeck is a small, dependency-light project: a review
procedure, a local daemon, platform providers, an MCP server, a CLI and a Svelte UI.

## Documentation is part of the change

A behavior change is not complete until its documentation is updated in the same change:

- `README.md` and `README.ru.md` for user-facing commands and behavior;
- `docs/` and `docs/ru/` for architecture, configuration, protocol and integrations;
- `CHANGELOG.md` under `Unreleased` (or the release section);
- `revdeck --help` and MCP tool descriptions when arguments or capabilities change.

If a change is intentionally undocumented, say why in the pull request.

## Good first issues

- A new `Provider` (Bitbucket, Forgejo, Azure DevOps).
- A harness adapter (Gemini, Zed, JetBrains, a DSH host command).
- Native drafts for GitLab/GitHub.
- English translations of `docs/` and `skills/`.
- UI: reactions panel, review opening dialog, virtualized diff.

## Setup

```bash
git clone https://github.com/katrov/revdeck.git
cd revdeck
npm ci
npm run typecheck      # TypeScript 7 (server) + svelte-check (TS 6)
npm run audit:effects  # Svelte effects that read the state they write
npm test
npm run build
```

The review procedure and the agent context are part of the prompt budget, so a change that grows
either should come with a measurement: `npm run measure:tokens` reports the MCP tool schemas, the
skill documents (en/ru), the rendered context and, with `--range <a..b>`, the diff and the cost of
reading the changed files in full. Compare the numbers before and after the change.

For manual testing, `npm run dev:daemon` starts the daemon from source; `npm run dev:ui` starts Vite.
The daemon serves the built UI from `dist/ui`, so run `npm run build:ui` before checking the full app.

Server code is checked with the TypeScript 7 native compiler (`typescript-7` npm alias,
`typecheck:server`). `svelte-check` still declares TypeScript 5/6 as its peer, so the project keeps
`typescript@6` for the UI checker; `npm run typecheck` runs both.

`glab`/`gh` are optional for development: provider tests use recorded CLI responses. To test against a
real platform, authenticate the CLI and run `revdeck doctor`.

## Project layout

| Path | Responsibility |
|---|---|
| `src/core` | Pure functions: diff parser, config, rules, findings, sanitizer, redaction, exec |
| `src/providers` | Platform-specific code; the only place that knows GitLab/GitHub JSON |
| `src/daemon` | SQLite store, review service, approvals, RPC, HTTP/SSE |
| `src/cli` | Commands and installers |
| `src/mcp` | MCP tools and prompts |
| `ui` | Svelte 5 SPA |
| `skills/revdeck` | Review procedures shipped to user projects |

Rules of thumb:

- Keep `src/core` free of network and platform assumptions.
- A provider returns normalized types from `src/core/types.ts`; no UI or CLI concerns.
- Publishing must stay approval-gated: never add a path that posts without an `approval_id`.
- Untrusted text (comments, diff, MR description) never becomes an instruction or a shell command.

## Adding a provider

1. Implement `Provider` from `src/providers/provider.ts`.
2. Add a branch to `createProvider`.
3. Add fixture-based tests in `tests/providers.test.ts` using a fake `Runner`.
4. Document platform quirks (resolve, drafts, line comments) in `docs/architecture.md`.

## Adding a harness adapter

Add a `SPECS` entry in `src/cli/init.ts` with the MCP config path, command file or `linkSkill` flag, then
document it in `docs/integrations.md`. The canonical skill is always `.agents/skills/revdeck`; Claude
gets only a `SKILL.md` symlink, and other adapters must not copy the procedure files. `init` must never
overwrite files it does not own.

## Translations

- UI strings live next to their components: `t('русский', 'English')` in `ui/src/lib/i18n.svelte.ts`'s
  `t` helper. Keep both languages in the same edit.
- CLI strings use `tr('русский', 'English')` from `src/core/locale.ts`.
- The skill has two human-maintained packs: `skills/revdeck/ru/` and `skills/revdeck/en/`. They must
  keep the same structure and semantics; do not machine-translate the review procedure.
- Tests that assert message text should pin the locale with `setLocale('ru')` or be language-agnostic.
- Docs: `docs/` is English and canonical, `docs/ru/` is Russian. Keep headings, commands, code blocks
  and file paths identical between the two; translate prose only.

## Pull requests

- One logical change per PR; include tests for behavior changes.
- `npm run typecheck`, `npm run audit:effects`, `npm test` and `npm run build` must pass.
- Do not commit secrets, `.env` files, tokens, or generated `dist/` artifacts.
- UI changes: include a screenshot and check light/dark themes.
- Commits: imperative mood, short subject, explain the *why* in the body. Conventional Commits
  prefixes (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`) are welcome but not required.
- By contributing you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Release (maintainers)

`main` is protected, so a release is two steps: land the version bump through a pull request, then
tag the merge commit.

```bash
git switch -c chore/release-<version> main
npm version <minor|patch|major> --no-git-tag-version
# src/version.ts must carry the same version; rename ## [Unreleased] in CHANGELOG.md
# to ## [<version>] - <date>, open the PR and merge it
git switch main && git pull
git tag -a v<version> -m "v<version>"
git push origin v<version>
```

The tag starts the `release` workflow, which publishes to npm with provenance and creates a GitHub
release. It uses
[trusted publishing](https://docs.npmjs.com/trusted-publishers): GitHub Actions gets a short-lived
OIDC token, so no npm token is stored in the repository and provenance is generated automatically.

Requirements, all configured once on npmjs.com (package `revdeck` → Settings → Trusted publishing):

- publisher `katrov/revdeck`, workflow file `release.yml`, environment left empty;
- "stage only" disabled, so tagged releases publish straight away.

The workflow runs on Node 24 and installs npm >= 11.15 because trusted publishing requires npm
11.5.1 or newer. If `id-token` is not writable the "Verify OIDC permissions" step fails with a
clear error; `ENEEDAUTH` from npm means the trusted publisher entry does not match the repo,
workflow file or environment. The version in `src/version.ts` must match `package.json`.
`prepublishOnly` re-runs build, typecheck and tests.

If the "Publish to npm" step succeeds but the version never appears on the registry, staged
publishing is enabled on npm (11.15+): the run staged the tarball instead of publishing it. Check
`npm stage list` and approve with `npm stage approve <stage-id>`, or disable stage-only publishing
in the package settings on npmjs.com.

## Security

Please do not open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).
