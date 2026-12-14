# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.22.0] - 2026-12-14

### Added

- MCP-only setup: the server instructions now point the agent to the new `revdeck_skill` tool, which
  serves `SKILL.md` and the other procedure documents from the installed package. Connecting the MCP
  server is enough for the agent workflow; `revdeck_context` names the tool for the current scenario,
  and the skill documents in en/ru point to it too.
- A `design` role (the alternatives lens, Criteria.md §11) is now part of the default plan: it judges
  the solution as a whole from both a defender's and an attacker's position — which alternatives
  existed in the code, why the chosen one is better or worse, what gets harder next, whether an ADR
  is needed — and returns the assessment as a block rather than a findings list. Roles now carry a
  `scope`: whole-diff lenses (`architecture`, `design`, `general`, `verifier`) run once, per-shard
  lenses run on every shard.
- The daemon now builds a deterministic lens plan for multi-agent reviews instead of cycling roles to
  fill the agent count: large diffs are auto-sharded (40 files per shard) and the `role × shard` task
  grid is batched by `agents`, so a 300+ file MR becomes a concrete fan-out plan in `revdeck_context`.
  Sharded reviews must record a `lens:` ledger in `coverage` — one `lens: <role> — <full|i/N>` line
  per plan task — and the daemon rejects a summary without it. The ledger is rendered as a **Lenses**
  block in the UI, the markdown report, `revdeck evidence` and the agent context.
- `revdeck design <N>` runs a focused alternatives/design pass: a single whole-diff lens (§11, §7,
  §5) that judges architecture and accepted decisions and proposes options from a defender's and an
  attacker's position. The assessment persists in a new `assessment` field of the summary, rendered in
  the UI, the markdown report, `revdeck evidence`, the published summary and the agent context, with
  clearly better alternatives surfaced as `major` and debatable ones as `question` findings.
- Every lens now carries a protocol, not just a focus: `security`, `performance`, `compatibility`,
  `docs`, `concurrency`, `ux`, `data`, `api`, `dependencies`, `observability`, `build` and `privacy`
  each got a checklist that says what to check and how to report (findings with `file:line`, a
  scenario and a `lens` tag, plus a short summary for the lead).
- Lenses are auto-selected from the diff: migrations pull in `data`, auth/payments `security`,
  OpenAPI/proto `api`+`compatibility`, lockfiles `dependencies`, CI/Dockerfile `build`, UI/i18n `ux`
  — appended to the configured roles and shown in the context as "lenses added by diff".
- Findings carry a `lens` field for provenance; `revdeck metrics` reports a per-lens breakdown (what
  each lens catches and its acceptance), and the lead records lens disagreements instead of silently
  dropping one. Large or risky diffs mark a mandatory verifier pass after collecting candidates.

### Changed

- `revdeck init` is now minimal: it writes `.revdeck.yml`, the `.gitignore` entries and, for Claude and
  Cursor, the project MCP entry. It no longer copies the skill into `.agents`/`.claude`, links
  `.claude/skills/revdeck/SKILL.md`, or generates `/revdeck` command/prompt files; procedures come from
  `revdeck_skill`. `revdeck eject` still removes those legacy files, and `revdeck doctor` reports the
  project MCP config instead of installed adapter files.

## [0.21.0] - 2026-12-11

### Added

- Built-in per-language defect checklist (`skills/revdeck/{en,ru}/LanguageRules.md`): concrete
  language-level patterns (null/undefined, async races, resource release, injection, XSS, weak
  randomness) for TS/JS, Go, Python, Java/Kotlin, Rust and SQL plus a universal grid. It primes the
  correctness/security pass so language bugs are not missed when the repository documents are silent
  about them; it is a recognition aid, not a rule source, and never sets a finding level by itself.
- The review procedure now opens with a short internal risk plan (`Summary` + severity-tagged risk
  points + what to inspect), requires a per-file coverage ledger (each changed file marked `reviewed`
  or `skipped(reason)`), and re-anchors a drifted finding line instead of publishing it.
- The `tests` role now judges scenario coverage instead of test presence: for every changed behavior
  it names the scenario (`input → observable result`) and the test that asserts it, checks that the
  assertion fails on reverted code and does not assert only a mock, and returns a ledger of
  `tests: <scenario> — covered|partial|missing — <test file:line>` lines. The daemon rejects a
  summary without that ledger when the diff adds or changes test files; a `tests: not checked —
  <reason>` line is the escape when the tests could not be inspected. The UI, markdown report,
  `revdeck evidence` and the agent context render it as a separate **Tests and scenarios** block.
- `npm run measure:tokens` reports the prompt budget — MCP tool schemas, skill documents (en/ru),
  the rendered context and, with `--range <a..b>`, the diff and the cost of reading the changed files
  in full. Tokens are a chars-per-token estimate for comparing releases, not for billing; the script
  warns when `dist/` is older than `src/`.

### Changed

- The agent context marks every changed file with its class (`[lock]`, `[generated]`, `[test]`,
  `[docs]`, `[config]`, `[style]`, `[app]`, `[other]`) and one line explains how to use it. The
  review procedure now bounds full-file reads: lock files are read as the version delta only,
  generated files through their source, docs and configs by changed lines and their neighborhood, and
  another file is opened in full only when the hunk needs the surrounding contract. `reviewed` in the
  coverage ledger means the change was reviewed at that depth; `skipped(reason)` is legitimate for a
  lock file, generated output, a mechanical rename or a file outside the review scope.
  `LanguageRules.md` is read by the matching language sections instead of as a whole file.
  On this repository's own diffs full-file reads were 7–9× the diff (up to 240 KB for 30 files, one
  lock file alone is 146 KB), so this removes the dominant prompt cost.

## [0.20.0] - 2026-12-03

### Added

- Local branch review without an MR: `revdeck review --local [--base <ref>]` builds a `base...HEAD`
  snapshot (merge-base, remote-tracking base preferred), serves the usual agent context and rules, and
  keeps findings/summary in daemon memory under a stable `local-…` id. `revdeck report --local
  [--out <file>]` renders a markdown report from the same view, `--ui` opens it as a read-only UI
  preview, and the `revdeck_local` MCP tool opens the snapshot for agents. Threads, reactions, checks,
  approvals, version history and publishing are not available for local reviews.
- The API client warns once in the console when a single path is requested more than 30 times per
  second — the signature of an effect that reads the state it writes. Recovery, retries and polling
  stay far below the threshold.
- `npm run audit:effects` parses every `$effect` in `ui/src` and reports the ones that read state they
  also write; the CI job fails on a finding that is not in the reviewed list. The list names each
  known-safe pattern with the reason it converges, so a new self-invalidating effect cannot sneak in
  again.

### Fixed

- The review Overview no longer refetches `/api/codeowners` and `/api/readiness` in an endless loop:
  its effect read the `readinessLoading` flag it also wrote, so every response started the next
  request (thousands per minute against the daemon and the platform). Loads are now keyed by the
  review id and guarded by request counters: opening a review, switching reviews and “Refresh
  readiness” send exactly one request each.

## [0.19.1] - 2026-11-30

### Fixed

- The UI no longer flashes the full-screen “lost connection to the daemon” card on a single network
  blip. Idle browser connections stay open for 65 seconds instead of Node's five-second default (a
  request could race into the socket the server was closing), an idempotent GET is retried once on a
  fresh connection, and a request that may have reached the daemon is checked against `/api/health`
  first. A mutation that fails this way now shows a “repeat the action” notice, and the card appears
  only when the daemon does not answer at all.

## [0.19.0] - 2026-11-29

### Added

- Check runs are stored as review evidence: `check_runs` keeps argv, exit code, redacted output and the
  commit of every executed check. The Rules tab, `revdeck checks --last`, the new read-only MCP tool
  `revdeck_checks` and `revdeck_context` show the latest run per check; a run on an older commit is
  marked stale, and `skipped` runs are never stored.
- `checks.list` RPC (read scope, available to the devcontainer bridge) and `revdeck context --shard`
  now also scopes `rules.get` to the shard files.
- `revdeck evidence <N> [--format md|json] [--out <file>]`: a portable review passport with rule
  documents and excerpt hashes, actual check runs with commits, findings with human decisions,
  publication counts and the event timeline. `evidence.get` RPC backs it; the artifact is generated on
  request and states explicitly that the agent model and harness are not recorded in v1.
- `verifier` role: an adversarial pass over the lead's candidate findings. The lead spawns it ad hoc
  (`revdeck context --role verifier`), passes the candidates JSON, and keeps only `confirmed` items;
  `needs-evidence` becomes a question and the pass is recorded in `coverage`. The role is not part of the
  default plan, and selecting a built-in role no longer requires listing it in `review.roles`.

### Changed

- Shards are partitioned by cohesion (a module directory stays together, a test follows the shard of its
  subject file) and balanced by changed lines instead of `index % N`. A shard gets rules only for its own
  paths and sees the names of the other files without their diff; the lead is instructed to run a
  cross-cut pass over the seams and to record the run axes in `coverage`.
- `AGENTS.md`, `CLAUDE.md`, `REVIEW.md`, `skills/`, `.agents/`, `.claude/`, `.codex/`, `.cursor/` and
  `.revdeck.yml` are high risk: a change to review rules or agent instructions always gets the full
  procedure and is never treated as "docs only".

### Fixed

- A check that exits with a non-zero code is recorded as `failed` with its exit code and output instead
  of a generic `error`, so a red `tsc`/test run is usable as evidence.
- A check that never started (missing binary, timeout, maxBuffer) is recorded as `error` and is not
  stored as a run, instead of a fake `failed (exit 1)` with empty output.
- Check evidence records the working-copy HEAD measured at run time; a run is only marked current when
  that SHA matches the review snapshot, and an unknown commit is no longer reported as stale.
- Shard requests are bounded (`1 ≤ index ≤ count ≤ min(32, files)`) on every path, so a malformed
  `shard` cannot allocate a huge array in the daemon; partition tie-breaks no longer depend on the
  process locale.

## [0.18.0] - 2026-11-28

### Added

- A branded reconnect page replaces the bare `401` page after a daemon restart or an expired launch
  token. It explains the rotated token/port, copies
  `revdeck daemon start && revdeck ui --open` and reloads itself as soon as a fresh link authorizes
  the browser. The page follows the browser language and the system theme.
- The UI shows a full-screen “daemon unreachable / session expired” card instead of raw
  `Failed to fetch` and `нет авторизации` errors. It probes `/api/health`, listens to browser
  `online`/visibility changes and recovers by itself; the copy button and focus handling work on
  plain-HTTP LAN origins too.
- The daemon reuses its last port on restart when the port is free (`daemon.port` in the state
  directory) and falls back to a random port when it is busy, so an open UI tab keeps its origin.
- `revdeck daemon logs --follow` and `--json`; log rotation at 1 MiB (`daemon.log.1`).
- `revdeck daemon start|restart --port <N>` and `revdeck daemon status --json` with a `/api/health`
  probe and a CLI/daemon version-mismatch warning.
- Unsaved replies and finding comments are backed up in `localStorage` and restored after a lost
  connection; they are saved to the daemon once it is reachable again.
- Tests for daemon report formatting, the launch page/CSP and the port hint.
- `revdeck tools status|install [glab|gh|all]` with `--dry-run` and `--json`: shows the detected
  versions and package manager, then installs only through user-level managers (Homebrew/winget) after
  `--yes` or a TTY prompt. pacman plans are printed for manual sudo execution; the daemon, MCP and the
  devcontainer bridge have no access to the command.
- `revdeck daemon logs --lines N` and the tail of the rotated `daemon.log.1` when the current log is
  short.
- `--json` for `revdeck daemon start/stop/restart`.
- Tests for install plans and rotated log tails.
- The Settings access card now detects a missing `glab`/`gh` and shows an install banner: an official
  installation link plus a copyable package-manager command when the host has Homebrew, pacman or
  winget. Nothing is installed or executed automatically; the banner reminds you to run
  `revdeck daemon restart`. `auth.status` returns this `install` guidance for humans only.

### Changed

- `revdeck daemon start|restart|status|logs|stop` and the foreground daemon banner print one compact,
  aligned summary (pid, UI link, socket, state, health, log); ANSI colors appear only in a TTY.
  A delayed “starting the daemon…” hint covers slow starts. `revdeck doctor` colors its checks and
  truncates tool errors at word boundaries.
- `npm run build:server` no longer deletes `dist/ui`, so the daemon cannot end up without the UI by
  accident.
- README and capabilities docs reflect that settings live in SQLite and the port is usually reused.

### Fixed

- A valid launch link (`/?t=…&review=…`) keeps non-token query parameters through the redirect; the
  previous `new URL('/', url)` dropped them.
- The UI URL in `daemon.json` and `/api/health` now use the host passed to `--host`, and the HTTP
  `Host` allow-list accepts that interface instead of always reporting `127.0.0.1`.

## [0.17.0] - 2026-11-27

### Added

- Settings has a **GitLab and GitHub access** card: it shows the `glab`/`gh` state for every platform
  host in the project registry and lets you paste a personal access token. The daemon checks the token
  with `GET /user` and passes it to the CLI on stdin, so `glab`/`gh` store it and revdeck keeps no copy;
  the form is disabled when the UI is not served from `127.0.0.1`.
- RPC methods `auth.status` and `auth.login` (human-only; the devcontainer bridge returns `CAPABILITY`).
  `auth.status` never returns a token, only the host, the account and a hint.
- `revdeck doctor` checks only the CLI of the project's platform and points to Settings when access is
  missing.
- Settings persist across daemon restarts: theme, interface language, hidden sections, auto-refresh and
  notifications are stored by the daemon in SQLite (`settings.get`/`settings.put`, human-only) instead
  of the browser's `localStorage`. The UI applies them before the first paint, so there is no theme or
  language flash.

### Fixed

- The access card has a gap between the token input and the buttons, and the host input uses the same
  style as the token input.

## [0.16.1] - 2026-11-27

### Fixed

- Manual header collapse is now pinned: scrolling, wheel/touch and tab switches do not reopen the
  header; only the restore button in the tabs row does.

## [0.16.0] - 2026-11-27

### Added

- The review header can be collapsed with a button in the header; while hidden, a restore button in the
  tabs row brings it back without scrolling. Manual collapse is not auto-reopened by the scroll timer.

## [0.15.0] - 2026-11-27

### Added

- The Overview shows CODEOWNERS matches for changed files, read from the working copy or the head
  commit; owners are shown as chips and the file can be opened in the Diff tab.
- Optional browser notifications for new open threads while the revdeck tab is in the background;
  Settings requests the browser permission and stores the choice locally.
- The Diff tab has an in-file search with match count and previous/next navigation, plus a persistent
  “wrap lines” toggle for long code.
- The Overview remembers the head commit you marked as reviewed (per review, in `localStorage`) and
  shows a banner when new commits arrived, with a link to the diff, the stale-findings count and a
  “mark reviewed” action.
- The Overview has a merge-readiness card: platform CI checks (GitHub check runs, GitLab pipeline),
  approvals, merge conflicts and open threads, with links to failing jobs and a manual refresh. It is
  read-only and cached for a minute.
- Line comments can be turned into suggested changes: the composer inserts a fenced `suggestion` block with
  the current line, so GitHub/GitLab can render and apply the fix after the normal publish approval.
- Review summaries can now be published as a final review: GitHub receives a review with an
  approve/request-changes/comment verdict, GitLab receives a note plus approve/unapprove. The
  existing approval hash covers the exact summary text and verdict, and the publish dialog shows
  both before anything is sent.
- The Diff tab now renders review context inline: open threads under their lines with notes and a quick
  reply composer, and agent findings with level, status and body. “Open” jumps to the full Threads or
  Findings tab. Replies still go through the normal publish confirmation.
- Reactions show a tooltip with the emoji label, count and usernames when hovered or focused.

### Fixed

- The review header now collapses on the Diff tab as well: the scroll handler follows the
  nested diff pane (wheel, scrollbar and keyboard scrolling), not only the outer content scroller.

## [0.14.0] - 2026-11-25

### Added

- The UI now notifies about a newer revdeck release. The daemon checks the npm `latest` dist-tag at
  most once every 24 hours (and caches failures briefly), `GET /api/update` returns the current and
  latest versions plus the release URL, the sidebar shows the running version with an update badge,
  a dismissible banner appears on review pages, and Settings has an About card with a manual check,
  release link and `npm install -g revdeck@latest` command. Set `REVDECK_UPDATE_CHECK=0` to disable
  the check; it never sends telemetry and never updates automatically.

## [0.13.0] - 2026-11-25

### Added

- The Diff tab expands hidden unchanged lines: the server serves the full file at the review
  commit (local `git show` first, provider raw API as a fallback), gaps between hunks show a
  "N hidden lines · show all" bar, and two arrow buttons grow a gap by 10 lines from either side.
- The Diff tab groups files into a GitLab-style folder tree: directories collapse individually,
  the whole tree can be hidden behind a slim rail and restored, and the panel width is resizable
  by drag or arrow keys (220–760 px) with the width and hidden state persisted in `localStorage`.
- The platform comment field on findings grows with its text instead of a fixed-height textarea.
- More UI hotkeys, listed in the command reference: `1`–`6` switch tabs; on the Diff tab `[`/`]`
  switch files, `f` focuses the file filter, `t` hides/shows the tree, `e` expands/collapses hidden
  lines and `v` marks the current file viewed; `Esc` cancels a line-comment composer. Letter
  shortcuts use the physical key, so they work on a non-Latin layout, and are ignored in text fields
  and dialogs. The command palette also lists the Analytics tab.
- Settings choose an auto-refresh interval (off/10/30/60 min, default 10 min). It repeats the header
  “Refresh” action while a review or preview is open, skips background tabs, typing and open
  dialogs, restarts the countdown after a manual refresh, and keeps the current preview if a silent
  refresh fails.

### Fixed

- Wide code snippets in findings keep the added/removed background across the full line when
  scrolled horizontally; the background no longer stops at the card width.
- A silent refresh no longer resets the open diff file, expanded hidden lines or the file tree when
  the commit and diff stats are unchanged.

## [0.12.2] - 2026-11-23

### Fixed

- The review header no longer flickers when scrolling to the bottom, especially on short content.
  Collapsing the header changes the content height and can clamp `scrollTop`; those layout-induced
  scroll events are now ignored, the hide action is suppressed near the bottom, and wheel/touch
  intent drives the toggle.

## [0.12.1] - 2026-11-23

### Added

- MR list navigation: opening a preview or review from the Open MRs/PRs page adds a clickable
  breadcrumb. Returning restores the list filters and scroll position.
- The review header collapses when the content is scrolled down and smoothly returns on scroll up;
  the Overview/Threads/Findings/Diff tabs stay visible at the top.

### Changed

- Documentation screenshots refreshed to the current UI, including the MR list, settings and review
  overview.

## [0.12.0] - 2026-11-23

### Added

- The UI now has an "Open MRs/PRs" page across registered projects with scope, project, text,
  author, target-branch and draft filters. Each row opens the read-only preview or creates a review.
- Added an interface theme switch: follow the system, force light, or force dark; the choice is
  stored in `localStorage`.
- Moved theme, language and command-reference entry points to a separate Settings page. The sidebar
  can hide the Features section; the choice is stored in `localStorage` and can be changed back in
  Settings.

### Fixed

- Review warning banners keep vertical spacing above and below the group, including the conflict
  banner, instead of sticking to the tabs.

## [0.11.0] - 2026-11-20

### Added

- Added MR/PR preview without creating a review: `POST /api/previews/open` fetches info, diff and
  threads into a 60-minute in-memory cache, the UI route `#/view/<ref>` is read-only, and the Diff tab
  is served from `/api/diff` against the preview cache. The open-review dialog has a "Preview only"
  action. Previews do not appear in the review list or quality metrics.
- Added an append-only `review_events` log and project-level quality metrics: acceptance,
  publish and rule-grounded rates, coverage completeness, time to first finding, review cycle,
  actor/event counts, and review merge/close transitions. Findings can carry an optional `rule`
  reference, and `ReviewInfo` now keeps `mergedAt`/`closedAt`.
- Review context now includes a conservative `risk` profile (`low`/`medium`/`high`, `fast`/`full`
  mode) and the UI shows a fast/full badge. The review procedure has a short fast pass for small,
  non-sensitive diffs; auth, migrations, CI, public contracts, lockfiles and large diffs force the full
  pass.
- `ReviewSummary` now carries `coverage`, `unknowns`, skipped `duplicates` and `ruleCandidates`. The
  summary card and agent context show what was actually checked and what could not be checked, so
  "no findings" is distinguishable from "not checked"; duplicates and rule gaps feed the project
  metrics.
- New findings of level `blocker` or `major` require a non-empty `body`; a title and comment alone are
  rejected as insufficient evidence. Existing findings remain re-saveable without a body.
- The Overview tab has an "Ask the agent" composer. Review-level questions are stored as
  `agentMessages`, shown in the agent context, and answered with the new `revdeck_messages` MCP tool
  (`revdeck messages <N> reply --as-agent --text ...` in the CLI). Messages are private to revdeck and are never
  published to the platform.
- Reviews now keep their merge context: `ReviewInfo.merge` carries the target branch, the diff
  base/head, and the platform merge state (`clean`, `conflict`, `behind`, `unknown` or `unavailable`).
  GitLab uses `has_conflicts`/`merge_status`/`detailed_merge_status`, GitHub uses
  `mergeable`/`mergeable_state`. The agent context and the UI show a "Branch and comparison base"
  section/banner, and the review skill requires checking it before reporting that there are no
  findings.

### Fixed

- Mergeability no longer treats GitLab non-ready statuses or GitHub `blocked`/`unstable`/`draft` as
  clean; `need_rebase` remains `behind`.
- Re-saving a legacy `blocker`/`major` finding without `body` works again; the body requirement now
  applies only to new findings.
- Quality metrics are scoped by the selected date range and sync time, and the event log no longer
  records every background heartbeat.
- Preview refresh bypasses the in-memory cache, keeps the selected file, and a failed preview no
  longer leaves the previous review on screen.
- Removed preview/review state leaks: opening a real review from preview clears the preview mode, and
  read-only previews hide the remaining thread editor and version-history remnants.

## [0.10.0] - 2026-11-19

### Added

- Threads and Findings are virtualized when a review has more than 30 items. The list measures pages
  of 10 cards and renders only the pages intersecting the scroll container plus one page of overscan;
  focused cards stay mounted, and deep links scroll to the target page. Small reviews keep the previous
  full render.

### Performance

- Opening an already-synced review no longer waits for `glab`/`gh`: `/api/state` returns the cached
  snapshot immediately and refreshes a stale one in the background, with the update delivered over
  SSE. The UI also caches the last four review states for instant switching. Snapshot reads, thread
  and finding snippets are now built once per view, and a one-entry snapshot cache avoids reparsing
  a large diff on every request. Background reloads merge into the current review instead of replacing
  it, so the Rules, Analytics and Diff tabs no longer restart their loaders on every SSE/poll tick.
- SSE now sends a named heartbeat and the UI only falls back to polling after 35 seconds without one;
  review, feature and project events reload only their own scope instead of every list, and project,
  review, feature, feature-detail and reaction lists are compared before assignment so an unchanged
  list does not re-render the sidebar or feature pages.

## [0.9.0] - 2026-11-19

### Added

- Explicit scenario entry points: `revdeck review <N|URL>` for someone else's MR and
  `revdeck feedback <N|URL>` for your own, matching `/revdeck review|feedback` in harness commands.
  `revdeck context --scenario review|feedback` and the MCP tool `revdeck_context` with
  `scenario=review|feedback` carry the same choice into the agent context; `revdeck open` stays neutral
  and prints the matching next command when the platform user and the MR author are known. Context
  marks whether the MR belongs to you and returns `scenario` / `suggestedScenario` in JSON and MCP
  structured content.
- `revdeck init` now upgrades a harness command file that still matches the previously generated
  template, so existing projects get the `review`/`feedback` router. A customized command file is left
  alone.

### Changed

- `revdeck review` is the explicit "someone else's MR" command instead of an undocumented alias of
  `revdeck context`. The context content, flags, RPC methods and stored reviews are unchanged.

## [0.8.1] - 2026-11-18

### Fixed

- `revdeck devcontainer --write` now writes `REVDECK_HOST_ROOT` as `${localWorkspaceFolder}` instead
  of a `${localEnv:HOME}`-relative path. Each developer's devcontainer tooling expands the variable
  to their own checkout, so the shared `devcontainer.json` no longer contains a user-specific path
  that breaks colleagues who clone into another folder. A Windows host path (`C:\...`) from Docker
  Desktop is passed to the daemon without POSIX normalization.

## [0.8.0] - 2026-11-18

### Changed

- Server typechecking runs on the TypeScript 7 native compiler (`typescript-7` npm alias,
  `typecheck:server`). `svelte-check` still requires TypeScript 5/6 as a peer, so the project keeps
  `typescript@6` for the UI checker; `npm run typecheck` runs both.

### Fixed

- Devcontainer path mapping: `revdeck devcontainer --write` records `REVDECK_HOST_ROOT` (the host
  working-copy path as a `${localEnv:HOME}` expression) in `containerEnv` and `remoteEnv`. The CLI and
  MCP server in the container map their worktree path to the host path before `reviews.open`,
  `reviews.remoteList` and `projects.register`, so the host daemon reads `.revdeck.yml`, rule
  documents, checks and local diff bases instead of falling back to auto-discovery. Reviews opened
  before the mapping keep the old root and must be reopened; a config root that is not visible to the
  reader now produces an actionable warning. `revdeck eject` removes the variable and the help/docs
  describe the mapping.

## [0.7.0] - 2026-11-18

### Security

- The devcontainer bridge is agent-scoped: only `read`/`draft` RPC methods are allowed; `publish.approve`,
  `publish.commit`, `checks.run`, decisions, platform writes, review removal and feature/project
  administration return `CAPABILITY`. The bridge info file contains an agent-scoped token, never the
  UI token; HTTP `/api/rpc` accepts it with read/draft only, and all UI `/api/*` endpoints reject it.
  The CLI refuses `--run --yes` and `--yes` for publish inside a devcontainer. Bridge protocol is
  now version 2.
- Rule and `context.sources` documents must be git-tracked, have a safe extension and are denied for
  local secrets (`.env*`, `.git/**`, `.npmrc`, `.revdeck.local.*`, keys). A tracked
  `.revdeck.local.yml` is ignored as a repository file. File reads verify the opened fd's realpath
  inside the repository, closing a parent-symlink TOCTOU.
- Feature note authors are set by the server: the bridge always writes `agent` notes and may change or
  delete only agent-authored notes; `notes.update` ignores server-only publication fields on the
  bridge.
- The checks confirmation in the UI shows the full argv; `revdeck checks` prints the commands before
  execution.
- Malformed Cookie headers and request targets now return `400` instead of terminating the daemon.
- Documentation (English and Russian) is updated for capabilities, bridge tokens, human-only checks,
  document policy, project management and the command reference.

### Changed

- Development dependencies: Vite 8.3.8 and Playwright Core 1.65.1. TypeScript 7.0.2 from the
  Dependabot development update is deferred: svelte-check 4.x requires TypeScript 5/6, so the bump
  would break `npm run typecheck`; it needs the dual TS6/TS7 `--tsgo` setup separately.

### Added

- `revdeck init --provider gitlab|github|auto`; generated configs now use the git-remote platform and
  fall back to `gitlab` when the host is not recognized (default for self-hosted GitLab).
- Project management in the UI: add a project from the projects home or switcher, edit its display
  title and working-copy roots, and delete a project with its cached reviews (`projects.update`,
  `projects.remove`, `/api/projects/update`, `/api/projects/remove`, `project` SSE event). Deleting
  never touches the platform.
- Command reference page (`#/help`): searchable CLI commands, examples, common flags and UI
  shortcuts with click-to-copy; reachable from the sidebar, the command palette and `h`.
- Brand assets: logo and icon variants in `docs/assets/brand`, a dark-mode README logo, a documentation index icon, UI favicon/Apple touch icons and the sidebar mark.

### Fixed

- The sidebar can be reopened from every view when it was collapsed before a review was selected;
  the floating menu button is no longer mobile-only.
- The projects header no longer leaves “Open review” on its own wrapped line: search and actions stay
  together, and the whole action group moves below the intro at narrow widths.

## [0.6.0] - 2026-11-16

### Added

- Cross-project features: human-created bundles of reviews with a Markdown brief/contract, roles and
  order (`features`, `feature_reviews`), combined read-only context, and feature UI (`#/features`,
  review badges, add-to-feature flow).
- Feature-scoped MCP sessions via `REVDECK_FEATURE`: only feature members are visible; drafts may be
  written to any member, while publishing remains per review and requires human approval.
- Feature-level contract (Markdown or OpenAPI): OpenAPI is parsed into operations, parameters,
  request bodies, responses and schemas; context marks which changed reviews mention each operation.
- Application profiles via `context.sources` / `context.maxBytes` in `.revdeck.yml`, included per
  project in the feature context.
- Feature notes/findings: stored on the feature, visible in UI/context, writable by humans and by an
  agent in a feature session (`revdeck_feature_note`); never published.
- Feature UI reorder (up/down) and delete, plus contract and notes editors.
- `revdeck_feature` MCP tool and `review-feature` prompt; `revdeck feature list|create|get|add|remove|context|update|archive|delete`.
- Capabilities and design documentation for features in English and Russian.
- Removing a tracked review that belongs to a feature is blocked until it is removed from the feature.
- Project separation: a `projects` registry with working-copy roots, a normalized
  `platform:host/project` key and a `reviews.project_key` column; existing databases are backfilled.
- Project switcher and projects home in the UI; the review queue is scoped to the selected project
  and the choice is kept in the URL and local storage.
- Project-scoped MCP server: it resolves the project from the repository root, lists only that
  project and rejects review ids/URLs from other projects. `REVDECK_ROOT` supports multi-root
  workspaces and devcontainers.
- `revdeck projects` and `revdeck projects add <path>`; `revdeck list --all` for a human-wide list.
- Project-isolation documentation (capabilities, architecture, protocol, configuration, integrations,
  threat model) in English and Russian.

### Fixed

- Config, rules and profile reads now resolve real paths and reject symlinked files or directories
  that escape the repository; all reads use `O_NOFOLLOW` for the final component.
- Feature notes written by an agent can only be updated/deleted by MCP when they were authored by an
  agent; human notes are read-only to MCP. Notes and profiles are quoted as data in feature context.
- Feature-context `maxBytes` is now a real cap (including brief, contract, profiles, notes and review
  sections); `context.maxBytes` is an aggregate per-project profile limit.
- A review URL from another configured project is rejected when opened from the wrong checkout.
- Feature member roles can be cleared; reorder rejects duplicate ids; up/down arrows move within the
  visible project group.
- UI navigation uses `pushState` for user transitions, ignores stale feature/review requests, resets
  feature-local forms when switching features, refreshes an open feature page on SSE, and exposes the
  sidebar on mobile project/feature pages.
- Feature badges and the active sidebar row use theme variables in dark mode.

### Changed

- Consolidated the daemon-first, project-scope and feature decision records into
  `docs/capabilities.md` / `docs/ru/capabilities.md`; the `docs/adr` directories were removed.
- Replaced the retired internal monorepo example with a neutral analytics-platform example and added
  tests for every example config.
- `revdeck list` and `revdeck status` default to the current repository's project; `--all` restores the
  previous global list.
- MCP `revdeck_open`, `revdeck_context` and the review tools no longer accept a working-copy `root` or
  project overrides; cross-project access is rejected unless it is opened through an explicit feature.

## [0.5.0] - 2026-11-13

### Added

- Analytics tab and `revdeck stats <N>` with accepted/rejected/pending findings, acceptance rate and
  rejected suggestions.
- Change groups (explicit `review.groups` or automatic by file kind/module) in Overview and context.
- Optional secret scan (`review.secrets`, `revdeck scan <N>`) with masked previews only.
- Optional review version history (`review.history`, `revdeck versions <N>`, Overview timeline).
- `.revdeck.local.yml` / `.revdeck.local.yaml` personal overrides with recursive merge, local array
  replacement, gitignore entries, and read-only escalation that cannot be disabled locally.
- Expanded built-in review roles and custom roles with title, description, criteria and instructions;
  role/shard context resolves them from the project config.
- `review.readOnly`: server-side ban on drafts, findings, comments, reactions, checks and publishing,
  with a UI banner and disabled publish action.
- Run configured checks from the Rules tab with explicit confirmation and per-check output; read-only
  reviews hide the runner.
- Batch review opening: `revdeck open 345 344 556` and an array input for `revdeck_open`; each review
  keeps its own agent group.
- Multi-agent review plan in `.revdeck.yml` (`review.agents`, `review.roles`) with role catalog, role/shard
  context via `revdeck context --role --shard` and MCP `role`/`shard`, plus lead/worker instructions in
  the skill.

## [0.4.6] - 2026-11-12

### Added

- A **Close thread** button in the thread card records the resolve intent and opens the publish
  confirmation, so a thread can be closed without hunting for the checkbox.

### Fixed

- Overview thread and line-comment paths truncate inside the card and have a copy button.

### Documentation

- Clarify that `rules.sources` takes exact document paths, not glob patterns.

## [0.4.5] - 2026-11-12

### Documentation

- Document why the rule-discovery warnings appear and how to remove them, plus MCP tool allowlists for
  Claude Code and Cursor.

### Fixed

- Long paths, URLs and headers no longer overflow cards: thread and line-comment paths truncate with a
  copy button, Markdown text wraps anywhere, and tables use fixed layout.

## [0.4.4] - 2026-11-12

### Fixed

- Thread and thread-comment reactions now appear immediately after the review loads or refreshes; the
  reaction list is written through Svelte's proxied review state instead of the raw snapshot.
- Sidebar review switches no longer lose the click to a background refresh: SSE/polling reloads are
  skipped while a review is loading, so the newly selected review always wins over the old one.

### Added

- Published findings start with a severity marker (🟥 blocker, 🟧 major, 🟨 minor, 🟦 question); the UI
  badges show the matching icon and color.

## [0.4.3] - 2026-11-12

### Fixed

- Text editing is no longer reset by background refreshes: SSE/polling updates are deferred while a
  text field has focus, thread draft responses do not overwrite newer input, and the agent reply on a
  line comment is now editable.

## [0.4.2] - 2026-11-12

### Added

- Remove a review from the local sidebar (the MR/PR on the platform is untouched).
- Copy a finding's file path from the card; long paths truncate with an ellipsis.
- A loading bar for review switches and a request guard so a slow older response cannot overwrite a
  newer review.

### Fixed

- Diff rows keep their colored background across the full horizontal scroll, including long code lines.
- Agent edits (summary, findings, replies, notes) reach the open UI immediately via SSE, with a 10-second
  polling fallback when SSE is unavailable.
- Devcontainer bridge permissions: `run`/`state` are `0755`, the bridge socket `0666`, `daemon.json`
  `0644`, while the private parent stays `0700`. The loopback HTTP server accepts
  `Host: host.docker.internal`, so macOS Docker Desktop works without `--host 0.0.0.0`. Missing
  `daemon.json` permissions and HTTP `Host` errors now produce distinct hints.
- `revdeck devcontainer --write` warns when it cannot find a repository MCP config for the
  user-level one.

### Documentation

- Added an explicit project rule: documentation is part of every change (`AGENTS.md`, `CONTRIBUTING.md`).
- Skills now ask for a short chat answer and put details in the summary/findings.

## [0.4.1] - 2026-11-12

### Fixed

- `revdeck daemon start --host` now warns when a daemon is already running and does not rebind;
  use `revdeck daemon restart --host 0.0.0.0`. `revdeck daemon install --host 0.0.0.0` writes the
  binding into the systemd unit / launchd plist.

## [0.4.0] - 2026-11-12

### Added

- Private **Note for the agent** on every finding; it is included in the CLI/MCP context and never
  published.
- Reactions on the MR/PR itself (description) in the UI, HTTP API and RPC, in addition to thread-note
  reactions. The current GitLab/GitHub user is stored with the review.
- Edit and delete own platform comments from the thread card; local line comments can also be edited and
  deleted before publishing.
- Devcontainer MCP: `revdeck devcontainer --write` adds the `REVDECK_*` env to the `revdeck` server in
  `.mcp.json` / `.cursor/mcp.json`, and a client in a devcontainer falls back to HTTP via the mounted
  `daemon.json` when the Unix socket is unavailable.

### Fixed

- The sidebar is ordered by the MR/PR update time, not by local sync time, so opening a review no longer
  reorders the list. Switching reviews keeps the active tab.

## [0.3.3] - 2026-11-12

### Fixed

- `revdeck init` installs only `.claude/skills/revdeck/SKILL.md` — a symlink to
  `.agents/skills/revdeck/SKILL.md`. The procedure files stay in `.agents`; old copied skill
  directories are replaced, and Windows gets a short shim instead of a directory copy.

## [0.3.2] - 2026-11-12

### Fixed

- The daemon resolves `glab`/`gh` outside its own `PATH` (mise/asdf shims, `~/.local/bin`, Homebrew) and
  accepts `REVDECK_GLAB`/`REVDECK_GH` overrides. `daemon install` captures the current PATH and resolved
  binary paths in the systemd unit/launchd plist. A missing CLI now returns an install/PATH hint instead
  of only `spawn glab ENOENT`; `doctor` prints the path resolved by the CLI and by the running daemon,
  so a service with an outdated PATH is visible.

## [0.3.1] - 2026-11-12

### Fixed

- GitLab upload URLs: relative `/uploads/...` links are no longer rewritten to `https://host/uploads/...`
  (GitLab expands them itself), and absolute host-only links are repaired to
  `https://host/-/project/<id>/uploads/...` using the review's project id. The UI uses the same
  project-aware base for images and videos.

## [0.3.0] - 2026-11-12

### Added

- UI: MR/PR description on the Overview; an **Open review** dialog (`o`) that opens a number or URL
  from the browser; deep links to threads, findings and diff lines with working Back/Forward; a file
  filter, per-review "viewed" checkboxes and previous/next file buttons in the diff.
- Markdown editor: paste and drag-and-drop image/video uploads, and `Ctrl/Cmd+B`, `Ctrl/Cmd+I`,
  `Ctrl/Cmd+K` formatting shortcuts.
- Mobile sidebar as an overlay with a backdrop; it is closed by default on narrow screens.

### Fixed

- Header actions wrap on mobile instead of squeezing the MR title.

## [0.2.3] - 2026-11-12

### Added

- Collapsible UI sidebar: the header button or `s` hides/shows it, and the choice is stored in
  `localStorage`.
- `rules.maxDocumentBytes` and `rules.maxTotalBytes` in `.revdeck.yml`. `0` (the new default) means no
  limit, so all rule documents are loaded; set a positive value to cap the context.

## [0.2.2] - 2026-11-12

### Added

- Markdown editor for thread replies, findings and line comments: Write/Preview tabs, a formatting
  toolbar, attachment upload, and rendered images/videos. GitLab `/uploads/...` links and
  `{width=... height=...}` attributes are supported; external images stay links and are not loaded.

## [0.2.1] - 2026-11-12

### Fixed

- `revdeck devcontainer --write` no longer writes absolute host paths into the shared
  `devcontainer.json`: mounts use `${localEnv:HOME}${localEnv:USERPROFILE}` and a stable
  `~/.local/state/revdeck/devcontainer/{run,state}` bridge. The daemon listens on a second RPC socket
  there for containers. Comments and formatting in an existing JSONC file are preserved.

## [0.2.0] - 2026-11-12

### Added

- Reactions on platform comments: thread cards in the UI, `revdeck react --note <id> --emoji <name>`,
  and the `reactions.list` / `reactions.toggle` RPC methods. Existing reactions and the current user's
  choice are shown for GitLab and GitHub.
- `revdeck eject`: removes the config, installed skills and command files, the `revdeck` MCP entry and
  the local cache from a repository. It is preview-only without `--yes` and leaves foreign files and
  other MCP servers intact.
- Attachments for comments: the UI **Attach** button and `revdeck attach` upload images and videos
  through the host daemon. GitLab project uploads return absolute URLs, relative `/uploads/` links are
  normalized to the platform host during publish, and the sanitizer allows images only from that host.
  Only raster images and videos with matching extension, MIME and file signature are accepted.
- Devcontainer support: `revdeck devcontainer --write` mounts the host runtime and state directories,
  sets `REVDECK_*` variables and marks the container, so revdeck reuses the host daemon and never runs
  `gh`/`glab` inside. `revdeck doctor` checks the host daemon in this mode; `revdeck daemon start
  --host` exposes the HTTP UI, and `revdeck eject` removes the generated mounts/env.

### Fixed

- `revdeck init` keeps one canonical skill in `.agents/skills/revdeck` (now including
  `agents/openai.yaml`) and links `.claude/skills/revdeck` to it instead of copying the procedure files.
  A copy is used only on platforms without symlink support.

## [0.1.0] - 2026-11-11

First public release.

### Added

- Daemon-first architecture: local daemon over a unix socket, SQLite state, multiple reviews.
- Providers for GitLab and GitHub via `glab`/`gh`: MR/PR info, unified diff, threads, replies,
  resolve, reactions, line comments, general comments.
- Approval-gated, idempotent publishing: preview → plan hash → approve → commit.
- CLI: `init`, `doctor`, `daemon`, `list`, `open`, `context`, `diff`, `threads`, `summary`,
  `findings`, `reply`, `notes`, `publish`, `rules`, `checks`, `export`, `import`, `ui`, `mcp`.
- MCP server with 13 tools, `review-mr` and `close-feedback` prompts.
- Svelte 5 UI: review queue, summary, threads with autosave, findings triage, virtualized-free diff
  with line comments, rules, publish dialog, command palette, SSE updates.
- Configurable per-project rules: path → document/section mapping, auto-discovery, checks.
- Harness adapters for Claude Code, Cursor, Codex, Gemini CLI, OpenCode, Copilot and DSH (MCP).
- Bilingual product: Russian and English UI with a switch, localized CLI/MCP/context, and separate
  Russian/English skill packs selected by `revdeck init --lang`.
- `output.language: auto | ru | en` for review output, independent of the interface language.
- English documentation as the canonical set under `docs/`, with Russian translations under `docs/ru/`.
- Security: token scrubbing, redaction, publish sanitizer, loopback-only UI, one-time launch token,
  cookie/Origin/Host checks, CSP.
- Docs: architecture, configuration, protocol, threat model and integrations.
- Tests: diff parser, core helpers, providers with recorded responses, service with a fake provider.
