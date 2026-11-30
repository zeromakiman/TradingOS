# V2.2 performance baseline (474516f)

Baseline revision: `474516f8cd012d6f0ed56c89063f312d60930615` ("perf: run functions in Frankfurt (fra1), next to
Supabase eu-central-1"), the head of `origin/main` that V2.2 starts from on `feature/v2.2-ux-workflow`.

Every V2.2 story must show two things: it adds no Supabase request, and it changes no protected file. Two local checks
show this, and the production timings below are the reference that story 9.4 measures again once.

## 1. Production timing baseline (fra1, 2026-11-18)

Source: Trading OS performance Phase 1 results (`_bmad-output/tradingos-performance/phase1-results.md` §2–3, BMAD
project). Release `474516f`, deployment `dpl_7baa5b9tK8Eq3eGQiL2ksB8bpbyQ`, live 2026-11-18 20:12 UTC, every function in
**fra1**. The figures come from the owner's signed-in session, 20:18–20:20 UTC, and 40 `tos-perf` lines, which contain
no ids, emails or query strings.

| Owner-measured | Before (`3cba168`, iad1) | After (`474516f`, fra1) | Target |
|---|---:|---:|---:|
| Initial loading | about 8 s | **2.61 s** | < 2 s |
| Navigation between pages | about 4 s | **1.16 s** | < 1 s |

Supabase calls per request in that session (the `calls` field of the `tos-perf` line):

| Page | Request | Calls | Dependent levels | Server render |
|---|---|---:|---:|---:|
| Today | document load | 26 | 8 | 1.82–1.85 s |
| Today | navigation | 21 | 8 | 0.70–0.83 s |
| Journal | navigation | 7 | 4 | 0.52–0.67 s |
| Accounts | navigation | 8 | 3 | 0.40 s |
| Review | navigation | 13 | 9 | 0.52 s |

The owner accepted these figures and closed the performance task on 2026-11-18. They are the timing baseline of V2.2
and are not measured again until story 9.4.

## 2. Why local counts are the per-story gate

- **Call counts come from the code and the seed.** The same code on the same seeded data makes the same Supabase calls
  on the local dev server as in production. So a local count that rises means the code reads more.
- **Local timings are not measured.** `next dev` on a workstation, with a loopback gateway, cannot be compared with
  fra1 next to Supabase eu-central-1. The gate therefore holds no timing. Timings stay the 2026-11-18 production figures
  until story 9.4 measures them again.
- **Local counts differ from the production counts in §1.** The seeded user has other accounts and trades than the
  owner, so the local numbers are their own baseline (`request-baseline.json`). They are compared with each other,
  never with §1.
- **Document loads and client navigations are counted separately** (`kind` `document` and `rsc` of the `tos-perf`
  line), because a navigation skips some of the reads a load makes. In production, Today made 26 calls on a load and
  21 on a navigation: a navigation sends `Next-Router-State-Tree`, so the shared `(app)` layout is not rendered again.
  The local navigation is measured the same way (§3), so its count is below the load's wherever that layout reads.

## 3. The two checks

### Request-count check

`scripts/local-stack/request-baseline.mjs` (with its pure core in `scripts/request-check.mjs`):

1. It signs in through `/login` as the seeded showcase user.
2. For each route it does a warm-up, then two document loads and two client navigations:
   - **Document load:** `page.goto(url)`, counted from the route's `document` line.
   - **Client navigation:** the way the app makes one. It loads an origin page as a document (`/settings`, or
     `/journal` when the target is `/settings`), waits until the log is quiet so that page's own line and its
     prefetches are not counted, then calls `window.next.router.push(url)` in the page. It counts the target route's
     `rsc` line. The navigation's RSC request must carry `Next-Router-State-Tree` and answer with a flight; no bare
     `RSC: 1` request is sent, because that renders the whole tree, `(app)` layout included, like a load.
3. It reads that request's `tos-perf` line from `.local/logs/app.log`. Two runs that differ make the route
   **unstable**, and the check fails instead of guessing.

Four details keep the count exact:

- Only one run measures at a time. The lock `.local/pids/request-baseline.pid` is created exclusively; a lock whose
  process is gone is replaced, and the refusal names the file to delete when no run is active. A second browser
  loading pages against the same dev server would add its lines to this run's.
- Dynamic pages are not served from the client router cache (Next's default `staleTimes.dynamic` of 0, which
  `next.config.ts` does not change), so every push reaches the
  server. A push that logs no line fails as missing.
- A run that still gets two lines for one request is measured once more. If it happens again, the run is reported.
- Before the first `tos-perf` line is read, only a missing line means the app does not log into `app.log` (exit 2);
  any other error, such as a lost session or an HTTP error, is reported as itself.

Routes:

- `/today` in All Accounts, on D and W.
- `/today` in the FTMO account, on D, W, M, Y and All.
- `/journal`, `/edge`, `/accounts`, `/accounts/:id`, `/review`.
- `/trades/:id` for each showcase state: todayWaiting, todayReady, todayPlannedLive, todayLiveFirst, todayClosed,
  liveFirstReviewed.
- `/trades/new`, `/trades/live/new`, `/settings`.

Keys are the logged route (ids are `:id`), plus `#<variant>` where one route is measured more than once:
`/today#one-account:w`, `/trades/:id#todayReady`. The baseline contains no id and no email.

- `docs/perf/request-baseline.json` holds the counts recorded at `474516f`.
- `docs/perf/request-allowances.json` holds the approved extra reads, each with its route key, kind, `extra`, reason
  and approval. The only allowance is **TD-S** (owner, 2026-11-20): +1 call on single-account Today for W, M, Y and
  All, on both kinds, and never on D.

What fails (exit 1): an undeclared increase, an increase beyond its allowance, a baseline route without a measured
line, and an unstable route. Each message names the route, the kind and both counts. A drop passes and is reported.
When the stack, the app or its log is unavailable, the check exits 2 and says how to start it.

```bash
# Git Bash, from the TradingOS repository
export PATH="/e/Astra/bmad/tools/bin/node:$PATH"
node scripts/local-stack/start.mjs                  # local stack (loopback services only)
node scripts/local-stack/seed-v2.mjs                # only if .local/seed-v2-users.json has no showcase user
npx pnpm@11.19.0 requests:check --start-app         # starts next dev for the run, measures, stops it
node scripts/local-stack/stop.mjs                   # when done
```

`--start-app` runs Next's CLI with node directly, with the environment `control.mjs` `startApp` uses. `startApp`
itself runs it through a detached `cmd.exe`, and on Windows that gives the server a console of its own, so none of its
output reaches `app.log`. Without `--start-app`, the app must already run on `:3000` and write its output into
`.local/logs/app.log`, for example `npx pnpm@11.19.0 dev >> .local/logs/app.log 2>&1` after `env.mjs`. An app started
by `screenshot.mjs` or `browser-smoke.mjs` does not, and the check exits 2 saying so.

`requests:record` writes the baseline again. It refuses when `src/`, `next.config.ts` or `pnpm-lock.yaml` differ from
`474516f`, so it cannot record a story's own changes as the baseline.

The counts depend on the seed too. The baseline records the seed it was measured against (`seed` in
`request-baseline.json`: the seeded user's `datasetVersion` and the day of its `seededAt`). `requests:check` compares
them with the local seed first. On a mismatch it exits 2 and says the seed changed, so a re-seed is not reported as a
code regression; the baseline must then be recorded again at `474516f`, with the owner's knowledge. A route can still
fail with the same seed once its seeded "today" trades lie further in the past. Then run `requests:check` in a
worktree at `474516f`. If it fails there too, the data aged and not the code: record the baseline again at `474516f`,
with the owner's knowledge.

### Protected-path guard

`npx pnpm@11.19.0 check:protected` (`scripts/check-protected-paths.mjs`) lists
`git diff --name-only --no-renames 474516f` (committed and uncommitted changes) and the untracked files, and fails
(exit 1) naming each path under:

- `supabase/migrations/**`
- `src/domain/**`
- `src/ai/*-contract.ts`, `src/ai/*-context.ts`
- `src/ai/periodic-facts.ts`, `src/ai/analysis-prompt.ts`
- `src/ai/evaluator-system-prompt.txt`, `src/ai/evaluation.schema.json`

It also fails on a region override that would move a function out of fra1:

- `vercel.json regions` anything but `["fra1"]`;
- `regions` set on any entry under `vercel.json` `functions`, naming the entry;
- a changed or untracked source file under `src/app/**` that exports `preferredRegion`, naming the path.

git runs with `core.quotePath=false`, so a non-ASCII path such as `src/domain/é.ts` is matched as itself, not in git's
quoted octal form. `--base=<revision>` compares with another revision. Exit 2 means git cannot resolve the base.

## 4. Story 9.4: measuring production again

Story 9.4 repeats the 2026-11-18 measurement once, for the consolidated V2.2 release, with the production
instrumentation that is already live (no new infrastructure):

1. **Owner-approved release only.** The owner approves the V2.2 production release. Nothing in this procedure deploys,
   and no Preview is made without the owner's approval.
2. **A signed-in session.** Shortly after the release, the owner uses the app signed in. The session loads Today
   (document loads), then navigates once per click through the sidebar pages: Journal, Accounts, Today and Review.
3. **Pull the logs within 30 minutes.** Run `bash .local/release-phase1/pull-logs.sh <label>` (git-ignored, read-only)
   within 30 minutes of the session, because Vercel Hobby keeps runtime logs for about 30 minutes. It saves the
   `tos-perf` lines, the CDN request records and the error lines.
4. **Compare with §3 of phase1-results.md.**
   - Compare document-load and navigation render spans, dependent levels and `calls` per page with the table in §1.
   - Check that every line reports `"region":"fra1"`.
   - Check the owner's load and navigation figures against 2.61 s and 1.16 s.
   - Call counts may differ from §1 only by approved allowances (TD-S).
