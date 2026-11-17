// Builds data/games/<season>.json for the live Sleeper season, in the same
// shape scrape-games.mjs writes for the NFL.com years, so every all-time stat
// on the site — team records, head-to-head, high and low scores, player
// careers — counts the season in progress alongside 2021-2025.
//
// Only finished weeks are written. A week counts as finished once the NFL has
// moved past it and every matchup has points on the board, so a week being
// played right now never lands in the history (the live pages already have it
// from Sleeper directly).
//
// Player identity is the fiddly part. The NFL.com years key players on NFL.com
// ids, which Sleeper does not carry, so the crosswalk is rebuilt from the data
// already on disk: "C. McCaffrey|RB" -> 2552478. A Sleeper player whose name
// and position match exactly one player in the archive inherits that id and
// his career continues; anyone else (a rookie, or an ambiguous name) gets a
// stable synthetic id derived from his Sleeper id, so he is his own player
// rather than being merged into somebody else's record.
//
// Usage: node scripts/fetch-sleeper-games.mjs [season]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { USERNAME_TO_FRANCHISE } from './sleeper-franchises.mjs';

const LEAGUE = '1374614405412560896';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAMES = path.join(ROOT, 'data', 'games');

// Today's twelve franchises, by the name Sleeper carries. Matches lib/teams.ts.
const FRANCHISE_ID = {
  Dimmy: 1,
  Thomo: 2,
  "De'Aaron Cronin": 3,
  'GinniVan Jefferson': 4,
  'Lavar Balls': 5,
  'Monke Vengeance': 6,
  'Tinkle Van Ginkel': 7,
  Dalts: 8,
  Paho: 9,
  ChiChi: 10,
  Brownlowrowbottom: 11,
  'Lucky Bison': 12,
};

// Sleeper's roster slots, in the names the NFL.com archive uses.
const SLOT = { WRRB_FLEX: 'W/R', REC_FLEX: 'W/R', FLEX: 'W/R', SUPER_FLEX: 'Q/W/R/T', IDP_FLEX: 'IDP' };

// Only the scoring inputs the site reads are carried across; the rest of
// Sleeper's 60-odd stat keys per player would just sit in the file unused.
const STAT = {
  pass_yd: 'passYds', pass_td: 'passTD', pass_int: 'passInt',
  rush_yd: 'rushYds', rush_td: 'rushTD',
  rec: 'rec', rec_yd: 'recYds', rec_td: 'recTD',
  fum_lost: 'fum',
  xpm: 'patMade', xpmiss: 'patMiss',
  fgm_0_19: 'fg0_19', fgm_20_29: 'fg20_29', fgm_30_39: 'fg30_39', fgm_40_49: 'fg40_49', fgm_50p: 'fg50',
  fgmiss_0_19: 'fgMiss0_19', fgmiss_20_29: 'fgMiss20_29', fgmiss_30_39: 'fgMiss30_39',
  fgmiss_40_49: 'fgMiss40_49', fgmiss_50p: 'fgMiss50',
  pts_allow: 'defPtsAllowed', sack: 'defSack', int: 'defInt', fum_rec: 'defFumRec',
  def_td: 'defTD', safe: 'defSafety', def_st_td: 'defRetTD', blk_kick: 'defBlock',
};

// Where two players share a name the archive cannot tell apart, the answer is
// written down rather than guessed. Sleeper id -> NFL.com id.
// 8154 Brian Robinson Jr.: an ATL running back in 2026, the same club as Bijan
// Robinson, so "B. Robinson, RB, ATL" no longer identifies anyone on its own.
const OVERRIDE = { 8154: 2568348 };

const get = async (u) => {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${r.status} ${u}`);
  return r.json();
};

// --- the crosswalk, rebuilt from the seasons already on disk -----------------
// NFL.com wrote "K. Walker" where Sleeper writes "K. Walker III", so suffixes
// come off both sides before anything is compared.
const norm = (name) => name.replace(/\s+(Jr\.?|Sr\.?|I{2,}|IV|V)$/i, '').trim();

// `self` is the season being written: a previous run's output is not evidence
// about anybody, and reading it back would make every id it invented look like
// a second player of the same name, which is exactly what the guard below
// throws away.
const archive = (self) => {
  const byName = new Map(); // "C. McCaffrey|RB" -> Set of ids
  const byTeam = new Map(); // "B. Robinson|RB|ATL" -> Set of ids
  const defs = new Map(); // "Texans" -> 100013
  for (const f of fs.readdirSync(GAMES).filter((n) => /^\d{4}\.json$/.test(n)).sort()) {
    if (Number(f.slice(0, 4)) === self) continue;
    for (const g of JSON.parse(fs.readFileSync(path.join(GAMES, f), 'utf8'))) {
      for (const side of [g.home, g.away]) {
        for (const p of side.players) {
          if (p.pos === 'DEF') { defs.set(p.name, p.playerId); continue; }
          const key = `${norm(p.name)}|${p.pos}`;
          (byName.get(key) ?? byName.set(key, new Set()).get(key)).add(p.playerId);
          if (p.proTeam) {
            const tk = `${key}|${p.proTeam}`;
            (byTeam.get(tk) ?? byTeam.set(tk, new Set()).get(tk)).add(p.playerId);
          }
        }
      }
    }
  }
  // A key that has belonged to more than one player is no use as a key: two
  // B. Robinsons at RB have to be told apart by the club they played for.
  const only = (m) => new Map([...m].filter(([, s]) => s.size === 1).map(([k, s]) => [k, [...s][0]]));
  return { ids: only(byName), byTeam: only(byTeam), defs, ambiguous: [...byName].filter(([, s]) => s.size > 1).map(([k]) => k) };
};

// --- go ----------------------------------------------------------------------
const SEASON = Number(process.argv[2]) || null;
const [league, users, rosters, state] = await Promise.all([
  get(`https://api.sleeper.app/v1/league/${LEAGUE}`),
  get(`https://api.sleeper.app/v1/league/${LEAGUE}/users`),
  get(`https://api.sleeper.app/v1/league/${LEAGUE}/rosters`),
  get('https://api.sleeper.app/v1/state/nfl'),
]);
const season = SEASON ?? Number(league.season);
if (season !== Number(league.season)) throw new Error(`Sleeper league is ${league.season}, not ${season}`);
const LAST_WEEK = (league.settings?.playoff_week_start ?? 15) - 1;

const userName = new Map(users.map((u) => [u.user_id, u.display_name.toLowerCase()]));
const franchise = new Map(rosters.map((r) => {
  const name = USERNAME_TO_FRANCHISE[userName.get(r.owner_id)];
  const id = FRANCHISE_ID[name];
  if (!id) throw new Error(`roster ${r.roster_id} maps to "${name}", which is not a franchise`);
  return [r.roster_id, { id, name }];
}));

const { ids: crosswalk, byTeam: crosswalkByTeam, defs: defIds, ambiguous } = archive(season);
const catalog = await get('https://api.sleeper.app/v1/players/nfl');
const schedule = await get(`https://api.sleeper.app/schedule/nfl/regular/${season}`);
// Who each NFL team plays in a given week, as "@LAC" or "KC".
const opponents = new Map();
for (const g of schedule) {
  opponents.set(`${g.week}|${g.home}`, g.away);
  opponents.set(`${g.week}|${g.away}`, `@${g.home}`);
}

const shortName = (p) => (p.position === 'DEF' ? p.last_name : `${(p.first_name ?? '?')[0]}. ${p.last_name}`);
// A Sleeper id is numeric for players and a team code for defences; either way
// the synthetic id has to be stable and well clear of the NFL.com range.
const syntheticId = (sid) => (/^\d+$/.test(sid)
  ? 900000000 + Number(sid)
  : 950000000 + [...sid].reduce((a, c) => a * 97 + c.charCodeAt(0), 0));

const unmatched = new Map();
// Which Sleeper players laid claim to each archive id, so two of them quietly
// becoming one career is caught here rather than discovered on the site.
const claims = new Map();
const line = (sid, slot, points, stats, week) => {
  const p = catalog[sid];
  if (!p) return null;
  const pos = p.position ?? '';
  const name = shortName(p);
  const key = `${norm(name)}|${pos}`;
  // The club he plays for settles a shared name; failing that, a name that
  // only ever belonged to one player in the archive is safe on its own.
  const known = OVERRIDE[sid] ?? (pos === 'DEF'
    ? defIds.get(name)
    : crosswalkByTeam.get(`${key}|${p.team ?? ''}`) ?? crosswalk.get(key));
  if (known) (claims.get(known) ?? claims.set(known, new Map()).get(known)).set(sid, name);
  if (!known) {
    const seen = unmatched.get(sid) ?? { label: `${name} (${pos}${p.team ? ` ${p.team}` : ''})`, points: 0 };
    seen.points += points ?? 0;
    unmatched.set(sid, seen);
  }
  const out = {};
  for (const [from, to] of Object.entries(STAT)) {
    const v = stats?.[from];
    if (v) out[to] = v;
  }
  return {
    slot,
    name,
    playerId: known ?? syntheticId(sid),
    pos,
    proTeam: pos === 'DEF' ? '' : (p.team ?? ''),
    opponent: opponents.get(`${week}|${pos === 'DEF' ? sid : p.team}`) ?? '',
    points: Math.round((points ?? 0) * 100) / 100,
    started: slot !== 'BN',
    stats: out,
  };
};

const games = [];
let skipped = [];
for (let week = 1; week <= LAST_WEEK; week++) {
  const rows = await get(`https://api.sleeper.app/v1/league/${LEAGUE}/matchups/${week}`);
  const scored = rows.filter((r) => (r.points ?? 0) > 0).length;
  // Still to come, or being played right now: the live pages own that week.
  if (scored < rows.length || (state.season === String(season) && week >= state.week)) {
    skipped.push(`${week} (${scored}/${rows.length} scored${week >= state.week ? ', current or later' : ''})`);
    continue;
  }
  const stats = await get(`https://api.sleeper.app/v1/stats/nfl/regular/${season}/${week}`);
  const byMatchup = new Map();
  for (const r of rows) if (r.matchup_id != null) byMatchup.set(r.matchup_id, [...(byMatchup.get(r.matchup_id) ?? []), r]);

  for (const [a, b] of [...byMatchup.values()].sort((x, y) => x[0].matchup_id - y[0].matchup_id)) {
    if (!b) continue;
    // The archive lists the lower franchise id away, which is how NFL.com's
    // own game ids read; keeping that makes 2026 ids look like every other year.
    const [away, home] = franchise.get(a.roster_id).id < franchise.get(b.roster_id).id ? [a, b] : [b, a];
    const side = (row) => {
      const f = franchise.get(row.roster_id);
      const starters = (row.starters ?? []).map((sid, i) => line(sid, SLOT[league.roster_positions[i]] ?? league.roster_positions[i], row.starters_points?.[i], stats[sid], week));
      const bench = (row.players ?? []).filter((sid) => !(row.starters ?? []).includes(sid))
        .map((sid) => line(sid, 'BN', row.players_points?.[sid], stats[sid], week));
      return {
        teamId: f.id,
        name: f.name,
        total: Math.round((row.points ?? 0) * 100) / 100,
        players: [...starters, ...bench].filter(Boolean),
      };
    };
    games.push({
      id: `${season}-${week}-${franchise.get(away.roster_id).id}-${franchise.get(home.roster_id).id}`,
      season,
      week,
      home: side(home),
      away: side(away),
    });
  }
  process.stdout.write(`week ${week}: ${byMatchup.size} games\n`);
}

// Nothing is written if two players would land on one career. Add the right
// answer to OVERRIDE above and run it again.
const collisions = [...claims].filter(([, who]) => who.size > 1);
if (collisions.length) {
  for (const [id, who] of collisions) {
    console.error(`archive id ${id} claimed by ${[...who].map(([sid, n]) => `${n} (sleeper ${sid})`).join(' and ')}`);
  }
  throw new Error(`${collisions.length} player id collision(s): resolve them in OVERRIDE before writing`);
}

const file = path.join(GAMES, `${season}.json`);
fs.writeFileSync(file, `${JSON.stringify(games, null, 1)}\n`);

// The index is what the Games page reads to know a season exists.
const indexFile = path.join(GAMES, 'index.json');
const index = JSON.parse(fs.readFileSync(indexFile, 'utf8')).filter((r) => r.season !== season);
index.push({ season, games: games.length, playerLines: games.reduce((n, g) => n + g.home.players.length + g.away.players.length, 0) });
index.sort((a, b) => a.season - b.season);
fs.writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);

// The season in play also gets a row in data/history.json, flagged as unfinished
// so the all-time records and team pages count it while the champions pages go
// on listing completed years only.
const rows = new Map();
for (const g of games) {
  for (const [me, opp] of [[g.home, g.away], [g.away, g.home]]) {
    const r = rows.get(me.teamId) ?? {
      teamId: me.teamId, name: me.name, wins: 0, losses: 0, ties: 0,
      winPct: 0, streak: '', pointsFor: 0, pointsAgainst: 0, finalRank: 0, form: [],
    };
    r.pointsFor += me.total;
    r.pointsAgainst += opp.total;
    const result = me.total > opp.total ? 'W' : me.total < opp.total ? 'L' : 'T';
    r[result === 'W' ? 'wins' : result === 'L' ? 'losses' : 'ties']++;
    r.form.push([g.week, result]);
    rows.set(me.teamId, r);
  }
}
const seasonTeams = [...rows.values()].map((r) => {
  const played = r.wins + r.losses + r.ties;
  const form = r.form.sort((a, b) => b[0] - a[0]);
  let run = 0;
  while (run < form.length && form[run][1] === form[0][1]) run++;
  delete r.form;
  return {
    ...r,
    winPct: played ? Math.round((r.wins / played) * 1000) / 1000 : 0,
    streak: form.length ? `${form[0][1]}${run}` : '',
    pointsFor: Math.round(r.pointsFor * 100) / 100,
    pointsAgainst: Math.round(r.pointsAgainst * 100) / 100,
  };
}).sort((a, b) => b.winPct - a.winPct || b.pointsFor - a.pointsFor);

const historyFile = path.join(ROOT, 'data', 'history.json');
const history = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
history[String(season)] = {
  year: season,
  teamCount: seasonTeams.length,
  champion: null,
  championTeamId: null,
  runnerUp: null,
  inProgress: true,
  throughWeek: Math.max(...games.map((g) => g.week)),
  teams: seasonTeams,
};
fs.writeFileSync(historyFile, `${JSON.stringify(history, null, 2)}\n`);

console.log(`\nwrote ${file}`);
console.log(`wrote ${historyFile}: ${season} through week ${history[String(season)].throughWeek}, ${seasonTeams.length} teams`);
console.log(`${games.length} games, ${index.find((r) => r.season === season).playerLines} player lines, weeks ${[...new Set(games.map((g) => g.week))].join(',')}`);
if (skipped.length) console.log(`not written: week ${skipped.join('; week ')}`);
console.log(`${crosswalk.size} archive players to match against${ambiguous.length ? `, ${ambiguous.length} names skipped as ambiguous` : ''}`);
if (unmatched.size) {
  const list = [...unmatched.values()].sort((a, b) => b.points - a.points);
  console.log(`${unmatched.size} players with no match in the archive get synthetic ids, most-scoring first:`);
  for (const u of list.slice(0, 20)) console.log(`  ${u.points.toFixed(1).padStart(7)}  ${u.label}`);
  if (list.length > 20) console.log(`  ... and ${list.length - 20} more under ${list[19].points.toFixed(1)}`);
}
