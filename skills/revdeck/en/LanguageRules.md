# Language defect checklist

Status: **a baseline checklist, not rules.** The normative criterion is still the repository's
documents (`Criteria.md`, sections 1–2). This file only tells the reviewer *what to look for* in the
changed code so language-level defects are not missed when the repository documents are silent about
them. A pattern listed here never sets a level by itself: a **blocker** or **major** still requires a
proven "input — result" scenario (`Criteria.md`, section 10), otherwise the item stays **minor** or
**question** (`Criteria.md`, section 12). When a repository document and a pattern here conflict, the
repository document wins.

How to use: map each changed file's extension to the section below (no match → "Universal"), scan the
diff against the matching patterns, then verify every candidate per `Criteria.md` before writing a
finding. This is a recognition aid, not a second rulebook.

**Precision guard — applies to every section:**

- Report only defects that are likely real in the changed code and its reachable context. A false
  positive costs reviewer trust and hides the real findings.
- Do not flag what deterministic tooling already catches (`tsc`, ESLint, `gofmt`, `go vet`,
  staticcheck, `clippy`, `rustc`, pyflakes…) unless the diff shows a concrete user-visible consequence
  those tools will not express.
- Before a non-local claim, read the actual call sites, ownership, synchronization and input
  boundaries. Do not infer concurrency, attacker control, resource ownership or an error contract from
  a function name or an import.
- A matched pattern is a lead, not a finding. Prove "input — result" before raising the level.

## Universal (any language)

- **Correctness:** missing boundary conditions; wrong handling of `null`/`undefined`/`empty`/`false`
  being conflated; exceptions/errors swallowed or converted into success; missing cleanup on error
  paths; off-by-one and index/capacity assumptions on empty input.
- **Security:** SQL/command/URL/path/header/template built from untrusted input without
  parameterization, validation, escaping or allowlisting; path traversal and unsafe archive
  extraction; secrets/credentials/tokens/personal data logged, returned in errors or embedded in
  source; weak randomness for keys/tokens/session ids/nonces; missing permission/ownership checks.
- **Performance:** N+1 queries; unnecessary loops or repeated work in hot paths; resources not
  released; quadratic string/buffer concatenation.
- **Maintainability / tests:** dead code; variables declared but never used; duplicated logic that
  should be shared; missing test for a changed correctness/concurrency/error/boundary branch.

## TypeScript / JavaScript / TSX / JSX

- **Null & types:** dereference or destructure without a null check; `any`, `@ts-ignore`, casts and
  `!` that hide a real `undefined`; `==`/`!=` instead of `===`/`!==`.
- **Async:** unhandled promise rejections; races on repeated calls (a stale response overwriting a
  newer one); missing cancellation/cleanup on unmount or argument change; sequential `await` in a loop
  where independent operations should use `Promise.all`; async code without error handling.
- **React/UI:** hooks rules (top level, only in React functions); effect dependencies and cleanup;
  side effects or API calls during render; leaked handlers/timers/subscriptions; inner components
  declared inside a component.
- **Security:** user input inserted via `innerHTML` (use `textContent` or escaping); `eval`,
  `new Function`, string forms of `setTimeout`/`setInterval`; `document.write`; XSS via unescaped
  input; prototype pollution (`Object.prototype`/`Array.prototype` mutation); API keys or sensitive
  data exposed.
- **Correctness:** mutation of a prop/state object shared across owners; closures capturing a loop
  variable that later changes; event handlers reading stale state; a string literal instead of an i18n
  key where the project uses i18n.

## Go

- **Nil & value semantics:** a typed nil pointer/map/slice/func/channel/error stored in a non-nil
  interface and later treated as absent; nil map written to; nil channel used unintentionally (blocks
  forever); nil pointer dereferenced on a reachable path.
- **Errors & contracts:** errors ignored, overwritten, or converted into a success/default that hides
  failure; `%v` wrapping when callers need `errors.Is`/`errors.As` (`%w`); `panic`/`log.Fatal`/
  `os.Exit` in request/worker/library/cleanup paths where an error can be returned; deferred cleanup
  that overwrites the primary error or drops a meaningful `Close`/`Commit`/`Rollback` error.
- **Concurrency & shared state:** copying a value after first use when it holds `sync.Mutex`/
  `sync.RWMutex`/`sync.Once`/`sync.Pool`/atomic state; `sync.Once` for work that must retry after
  failure; unsynchronized reads/writes of shared maps/slices/counters; check-then-act that can
  interleave; `RLock` while mutating; `WaitGroup.Add` racing with `Wait`.
- **Context & goroutines:** `context.Background()`/`TODO()` on a request path that should inherit
  deadline/cancellation; `WithCancel`/`WithTimeout` whose cancel is never called; goroutines that
  outlive their owner with no shutdown or way to observe errors; goroutine capturing a loop variable
  that later changes.
- **Resources & timers:** `http.Response.Body`, `sql.Rows`, files, transactions not closed on all
  paths; `rows.Err()` omitted after the loop; `defer` inside a loop that delays closing until function
  return; timers/tickers left running after work ends.
- **Security:** `math/rand` for keys/tokens/session ids (use `crypto/rand`); `os/exec` with untrusted
  input in the argument vector; `text/template` used for HTML; SQL built by string concatenation;
  secrets logged or returned in errors.

## Python

- **Errors & resources:** a bare `except:` or `except Exception:` that swallows the error; a file,
  connection, cursor or transaction not closed on the error path (or a missing `with`); a mutable
  default argument (`def f(x=[])`); a loop variable captured in a late-bound closure.
- **Concurrency/async:** shared mutable state mutated without a lock where a path is concurrent; an
  `asyncio` coroutine awaited in a loop where `asyncio.gather` applies; missing cancellation handling.
- **Security:** string-format/`%`/`f`-string SQL (`execute(f"...{x}")`) instead of parameterized
  queries; `eval`/`exec`/`pickle.loads` on untrusted input; `subprocess` with `shell=True` and
  untrusted input; secrets in logs/config; weak `random` for tokens (use `secrets`).
- **Correctness:** `is` used for value comparison; integer/bytes boundaries on untrusted sizes;
  mutable class attribute shared across instances unintentionally.

## Java / Kotlin

- **Null:** a dereference of a value that an input or constructor can produce as `null`; nullable
  platform types from interop treated as non-null; a `null` check that is missing before a call on a
  required path.
- **Resources & concurrency:** a `Stream`/`Connection`/`Reader`/`Writer` not closed (try-with-resources
  missing); a shared `SimpleDateFormat`/`HashMap` used from multiple threads; check-then-act on shared
  state without synchronization; a thread/executor not shut down.
- **Security:** SQL built by string concatenation instead of `PreparedStatement`; `Runtime.exec`/
  `ProcessBuilder` with untrusted input; secrets hardcoded or logged; XXE/deserialization of untrusted
  data.
- **Kotlin:** `!!` that hides a real null; a `lateinit` read before initialization; mutable shared
  state captured by a coroutine on a different dispatcher.

## Rust

- **Unsafe & ownership:** `unsafe` without a documented invariant and bounds/lifetime check; a
  `clone()`/`to_owned()` that hides a borrow the API could avoid; `unwrap()`/`expect()` on a path the
  input can reach (prefer `?` or explicit handling); a `lock()` held across an `await`.
- **Concurrency:** `Rc` sent across threads instead of `Arc`; shared `Cell`/`RefCell` in a
  multi-threaded context; a `Mutex`/`RwLock` held during blocking I/O or long work.
- **Correctness:** integer overflow/underflow in release builds on untrusted sizes; indexing without a
  bounds check on empty input; `panic!` in a library path instead of returning `Result`.

## SQL

- **Injection:** values concatenated into a query string instead of bound parameters.
- **Correctness:** missing `WHERE` on `UPDATE`/`DELETE`; `SELECT *` where a column list is required for
  stability; missing transaction/`COMMIT`/`ROLLBACK` on multi-statement changes; a migration that is
  not idempotent or not backward-compatible with already-stored data.
