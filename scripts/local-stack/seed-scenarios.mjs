// The seed scenarios later V2.2 checks need, read from the local database for the users seed-v2.mjs seeded, and how
// status.mjs reports them. The SQL is built here; parsing and the report lines are pure (fixtures/seed-v2-scripts.test.mjs).

/** [key, what the scenario is], in report order. */
export const SEED_SCENARIOS = Object.freeze([
  ["belowStart", "an account below its starting balance (Balance from trades)"],
  ["fourInstruments", "an account with 4 instruments"],
  ["nineInstruments", "an account with 9 instruments"],
  ["noLiveTrades", "a user with no live trades"],
  ["twoLiveTrades", "a user with two live trades"],
  ["aiCompleted", "a completed AI request"],
  ["aiFailed", "a failed AI request"],
  ["aiUnconfirmed", "an unconfirmed AI request (accounting uncertain, reservation held)"],
  ["recordedDiffers", "a recorded balance that differs from Balance from trades"],
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One row per user id: `id|belowStart|four|nine|liveCount|aiCompleted|aiFailed|aiUnconfirmed|recordedDiffers`. */
export function scenarioSql(userIds) {
  const ids = userIds.filter(id => UUID.test(id));
  if (!ids.length) return null;
  const list = `array[${ids.map(id => `'${id}'`).join(",")}]::uuid[]`;
  return `with acct as (
    select a.user_id,
      (select p.starting_balance from public.account_profiles p where p.account_id = a.id order by p.id desc limit 1) as start,
      coalesce((select sum(o.net_pnl) from public.trade_outcomes o where o.account_id = a.id), 0)
        + coalesce((select sum(c.net_pnl) from public.trade_unplanned_closes c where c.account_id = a.id), 0) as realized,
      (select count(distinct i.symbol) from public.instrument_versions i where i.account_id = a.id) as instruments,
      (select o.balance from public.account_observations o where o.account_id = a.id order by o.recorded_at desc, o.id desc limit 1) as recorded
    from public.accounts a where a.user_id = any(${list})
  ), ai as (
    select c.user_id, r.status from public.bias_challenges c join public.bias_challenge_results r on r.challenge_id = c.id where c.user_id = any(${list})
    union all select v.user_id, r.status from public.trade_timeline_reviews v join public.trade_timeline_review_results r on r.review_id = v.id where v.user_id = any(${list})
    union all select w.user_id, r.status from public.weekly_ai_reviews w join public.weekly_ai_review_results r on r.review_id = w.id where w.user_id = any(${list})
  )
  select u.id,
    coalesce(bool_or(a.start is not null and a.realized < 0), false),
    coalesce(bool_or(a.instruments = 4), false),
    coalesce(bool_or(a.instruments = 9), false),
    (select count(*) from public.trade_ledger l join public.trades t on t.id = l.id where t.user_id = u.id and l.lifecycle = 'LIVE'),
    exists (select 1 from ai where ai.user_id = u.id and ai.status = 'COMPLETED'),
    exists (select 1 from ai where ai.user_id = u.id and ai.status = 'FAILED'),
    exists (select 1 from public.ai_usage_records x where x.user_id = u.id and x.disposition = 'UNCERTAIN'),
    coalesce(bool_or(a.start is not null and a.recorded is not null and a.recorded <> a.start + a.realized), false)
  from unnest(${list}) as u(id) left join acct a on a.user_id = u.id
  group by u.id`;
}

/** The scenario flags of each user id, from psql `-At -F '|'` output of scenarioSql. */
export function parseScenarioRows(text) {
  const flags = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const cells = line.trim().split("|");
    if (cells.length !== 9 || !UUID.test(cells[0])) continue;
    const yes = cell => cell === "t";
    const live = Number(cells[4]);
    flags.set(cells[0], {
      belowStart: yes(cells[1]), fourInstruments: yes(cells[2]), nineInstruments: yes(cells[3]),
      noLiveTrades: live === 0, twoLiveTrades: live === 2,
      aiCompleted: yes(cells[5]), aiFailed: yes(cells[6]), aiUnconfirmed: yes(cells[7]), recordedDiffers: yes(cells[8]),
    });
  }
  return flags;
}

/**
 * The report: one line per scenario with the seeded users (by email) that have it, and `missing`, the scenarios no
 * seeded user has. `users` are the entries of .local/seed-v2-users.json (only `id` and `email` are read).
 */
export function scenarioReport(users, flags) {
  const missing = [];
  const lines = SEED_SCENARIOS.map(([key, label]) => {
    const holders = users.filter(user => flags.get(user.id)?.[key]).map(user => user.email);
    if (!holders.length) missing.push(key);
    return `${holders.length ? "yes" : "NO "}  ${label}${holders.length ? `: ${holders.join(", ")}` : ""}`;
  });
  return { lines, missing };
}
