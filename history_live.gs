/**
 * history_live.gs — League History career table, derived from ESPN and kept current weekly.
 *
 * ES5 ONLY. This project runs the deprecated Rhino runtime — no const/let, no arrow
 * functions, no template literals, no Array.prototype.find.
 *
 * WHAT THIS REPLACES
 * The career table used to read LEAGUE_HISTORY_JSON, a hand-kept Script Property refreshed
 * once a year. It was regular-season only, frozen at 2025, and wrong for most franchises.
 * Record, points and PPG are now DERIVED from the H2HLog sheet (ESPN, member-GUID keyed),
 * and the current season is folded in as each week goes final.
 *
 * Also serves the RECORD BOOK (waHistRecords_, bottom of file) from the same log, and names
 * franchises that have left the league (waHistDeparted_) from the names they played under.
 *
 * WHAT IS STILL THE BASELINE
 * Titles, average finish, best draft steal and the canon name still come from
 * LEAGUE_HISTORY_JSON. They are end-of-season facts, not weekly ones.
 *
 * THREE CATEGORIES, NEVER MIXED
 * Every ESPN matchup carries playoffTierType. It is stored in H2HLog's `tier` column and
 * each tier is aggregated on its own:
 *   regular      tier NONE
 *   playoff      tier WINNERS_BRACKET (includes the 3rd-place game ESPN puts in that bracket)
 *   consolation  any other tier (LOSERS_CONSOLATION_LADDER, WINNERS_CONSOLATION_LADDER, ...)
 * A playoff BYE has no opponent; it is logged with a blank guid and never counted as a game.
 *
 * DEPENDS ON (all already in the project)
 *   h2hlog.gs  waH2hFetch_, waH2hGuidMap_, waH2hSheet_, waH2hCols_, WA_H2H_FROM, WA_H2H_CACHE
 *   Code.gs    getLeagueHistory_, jsonOut_, ESPN_SEASON
 *
 * ROUTE (one line in Code.gs doGet, guarded form):
 *   if (e && e.parameter && e.parameter.action === 'history_live') return waHistoryLive_(e);
 *
 * ONE-TIME SETUP, in the editor:
 *   1. syncH2hLogFull()          — rewrites every season with the tier column and fixes ties
 *   2. previewHistoryReconcile() — derived regular season vs the old hand-kept numbers
 *   3. installWeeklyHistorySync() — daily 5am run; a run only changes rows when a week goes final
 */

var WA_HIST_CACHE = 'wa_hist_live_v1';
var WA_HIST_TTL   = 3600;
var WA_HIST_TIER  = 'tier';
/* Team names AS PLAYED, per meeting. Only used to name franchises that have since left the
   league (current franchises are always named from the registry). Never used as a key. */
var WA_HIST_NAME_A = 'name_a';
var WA_HIST_NAME_B = 'name_b';

function waHistCategory_(tier) {
  var t = String(tier || 'NONE').toUpperCase();
  if (t === 'NONE' || t === '') return 'regular';
  if (t === 'WINNERS_BRACKET') return 'playoff';
  return 'consolation';
}

/* Make sure the sheet has the `tier`, `name_a`, `name_b` headers. Appended at the end, never
   inserted, so every existing column keeps its index and nothing reading H2HLog by position
   can shift. */
function waHistEnsureTier_(sh) {
  var lastCol = sh.getLastColumn();
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var cols = waH2hCols_(header);
  [WA_HIST_TIER, WA_HIST_NAME_A, WA_HIST_NAME_B].forEach(function (h) {
    if (cols[h] === undefined) {
      sh.getRange(1, header.length + 1).setValue(h);
      header.push(h);
      cols[h] = header.length - 1;
    }
  });
  return header;
}

function waHistTeamNames_(d) {
  var m = {}, teams = (d && d.teams) || [], i, t, nm;
  for (i = 0; i < teams.length; i++) {
    t = teams[i];
    nm = String(t.name || ((t.location || '') + ' ' + (t.nickname || ''))).replace(/\s+/g, ' ').trim();
    if (nm) m[t.id] = nm;
  }
  return m;
}

/* ---------------------------------------------------------------------------
 * syncH2hLog(full) — write ESPN meetings into H2HLog.
 *   full=false: the current season only (the weekly job).
 *   full=true:  every season from WA_H2H_FROM, to stamp `tier` on old rows and fix ties.
 * IDEMPOTENT, same row identity as backfillH2hLog (season|week|guid_a|guid_b), and it
 * never touches a row whose source is 'manual'.
 * ------------------------------------------------------------------------ */
function syncH2hLog(full) {
  var sh = waH2hSheet_();
  var header = waHistEnsureTier_(sh);
  var cols = waH2hCols_(header);
  var width = header.length;

  var vals = sh.getDataRange().getValues();
  var rowAt = {}, isManual = {}, i, key, needFull = false;
  for (i = 1; i < vals.length; i++) {
    key = [vals[i][cols.season], vals[i][cols.week], vals[i][cols.guid_a], vals[i][cols.guid_b]].join('|');
    rowAt[key] = i + 1;
    if (String(vals[i][cols.source]) === 'manual') isManual[key] = true;
    else if (!String(vals[i][cols.tier] || '') ||
             !String(vals[i][cols.name_a] || vals[i][cols.name_b] || '')) needFull = true;
  }
  /* A sheet with untagged or unnamed rows: walk everything once. */
  if (needFull) full = true;

  var thisSeason = Number(ESPN_SEASON) || (new Date()).getFullYear();
  var from = full ? WA_H2H_FROM : thisSeason;
  var appended = [], updated = 0, protectedRows = 0, report = [], y;

  for (y = from; y <= thisSeason; y++) {
    /* 'teams', not 'schedule': for the CURRENT season the leagueHistory endpoint answers
       with a schedule but no teams, which would map every guid to blank. Asking for teams
       skips that shape and lands on seasons/Y, which carries both. */
    var d = waH2hFetch_(y, 'teams');
    if (!d || !d.schedule || !d.schedule.length) { report.push(y + ': UNREACHABLE'); continue; }
    var guidOf = waH2hGuidMap_(d);
    var nameOf = waHistTeamNames_(d);
    var sch = d.schedule, kept = 0, byes = 0, j;

    for (j = 0; j < sch.length; j++) {
      var m = sch[j];
      if (!m.winner || m.winner === 'UNDECIDED') continue;      /* unplayed or in progress */
      var aId = m.away ? m.away.teamId : null, hId = m.home ? m.home.teamId : null;
      var ga = (aId !== null && guidOf[aId]) || '', gh = (hId !== null && guidOf[hId]) || '';
      if (!m.away || !m.home) byes++;

      var aS = (m.away && m.away.totalPoints) || 0;
      var hS = (m.home && m.home.totalPoints) || 0;
      /* TIE gets no winner. backfillH2hLog credited ties to the home side. */
      var winner = m.winner === 'AWAY' ? ga : (m.winner === 'HOME' ? gh : '');
      var tier = String(m.playoffTierType || 'NONE');
      var flip = ga > gh;

      var row = [], c;
      for (c = 0; c < width; c++) row.push('');
      row[cols.season]      = y;
      row[cols.week]        = m.matchupPeriodId;
      row[cols.playoff]     = tier !== 'NONE';
      row[cols.guid_a]      = flip ? gh : ga;
      row[cols.guid_b]      = flip ? ga : gh;
      row[cols.score_a]     = flip ? hS : aS;
      row[cols.score_b]     = flip ? aS : hS;
      row[cols.winner_guid] = winner;
      row[cols.espn_team_a] = flip ? hId : aId;
      row[cols.espn_team_b] = flip ? aId : hId;
      row[cols.source]      = 'espn';
      row[cols.tier]        = tier;
      var na = (aId !== null && nameOf[aId]) || '', nh = (hId !== null && nameOf[hId]) || '';
      row[cols.name_a]      = flip ? nh : na;
      row[cols.name_b]      = flip ? na : nh;

      key = [row[cols.season], row[cols.week], row[cols.guid_a], row[cols.guid_b]].join('|');
      if (isManual[key]) { protectedRows++; continue; }
      if (rowAt[key] > 0) {
        sh.getRange(rowAt[key], 1, 1, width).setValues([row]);
        updated++;
      } else if (!rowAt[key]) {
        appended.push(row);
        rowAt[key] = -1;
      }
      kept++;
    }
    report.push(y + ': ' + kept + ' decided meetings' + (byes ? ' (' + byes + ' byes)' : ''));
  }

  if (appended.length) {
    sh.getRange(sh.getLastRow() + 1, 1, appended.length, width).setValues(appended);
  }
  var cache = CacheService.getScriptCache();
  cache.remove(WA_H2H_CACHE);
  cache.remove(WA_HIST_CACHE);

  var out = { full: !!full, appended: appended.length, updated: updated,
              manual: protectedRows, seasons: report };
  Logger.log('syncH2hLog: ' + JSON.stringify(out));
  return out;
}

function syncH2hLogFull() { return syncH2hLog(true); }

/* The scheduled entry point. Kept separate so the trigger has a stable name. */
function weeklyHistorySync() { return syncH2hLog(false); }

function installWeeklyHistorySync() {
  var all = ScriptApp.getProjectTriggers(), i;
  for (i = 0; i < all.length; i++) {
    if (all[i].getHandlerFunction() === 'weeklyHistorySync') ScriptApp.deleteTrigger(all[i]);
  }
  ScriptApp.newTrigger('weeklyHistorySync').timeBased().everyDays(1).atHour(5).create();
  Logger.log('weeklyHistorySync: daily ~5am trigger installed (script time zone '
             + Session.getScriptTimeZone() + ')');
}

/* ---------------------------------------------------------------------------
 * Aggregation. Pure: takes sheet values, returns per-guid tallies. No services touched,
 * so it can be tested off-platform.
 * ------------------------------------------------------------------------ */
function waHistEmpty_() { return { w: 0, l: 0, t: 0, games: 0, pf: 0, pa: 0 }; }

function waHistAggregate_(vals, thisSeason) {
  var out = { byGuid: {}, throughWeek: null, currentSeasonGames: 0 };
  if (!vals || vals.length < 2) return out;
  var cols = waH2hCols_(vals[0]);
  var hasTier = cols[WA_HIST_TIER] !== undefined;
  var i, s;

  function bucket(g) {
    if (!out.byGuid[g]) out.byGuid[g] = { regular: waHistEmpty_(), playoff: waHistEmpty_(),
                                          consolation: waHistEmpty_(), seasons: {} };
    return out.byGuid[g];
  }
  function add(b, mine, theirs, result) {
    b.games++; b.pf += mine; b.pa += theirs;
    if (result === 'W') b.w++; else if (result === 'L') b.l++; else b.t++;
  }

  for (i = 1; i < vals.length; i++) {
    var r = vals[i];
    var ga = String(r[cols.guid_a] || ''), gb = String(r[cols.guid_b] || '');
    if (!ga || !gb) continue;                                  /* bye, or an unmapped side */
    var tier = hasTier ? r[cols.tier] : '';
    var cat;
    if (hasTier && String(tier || '')) cat = waHistCategory_(tier);
    else {
      var po = r[cols.playoff] === true || String(r[cols.playoff]).toLowerCase() === 'true';
      if (po) continue;          /* untagged playoff row: can't tell bracket from consolation */
      cat = 'regular';
    }
    var season = Number(r[cols.season]), week = Number(r[cols.week]);
    var sa = Number(r[cols.score_a]) || 0, sb = Number(r[cols.score_b]) || 0;
    var wg = String(r[cols.winner_guid] || '');
    var resA = wg === ga ? 'W' : (wg === gb ? 'L' : 'T');
    var resB = resA === 'W' ? 'L' : (resA === 'L' ? 'W' : 'T');

    var A = bucket(ga), B = bucket(gb);
    add(A[cat], sa, sb, resA); A.seasons[season] = 1;
    add(B[cat], sb, sa, resB); B.seasons[season] = 1;

    if (season === thisSeason) {
      out.currentSeasonGames++;
      if (out.throughWeek === null || week > out.throughWeek) out.throughWeek = week;
    }
  }

  for (s in out.byGuid) {
    if (!out.byGuid.hasOwnProperty(s)) continue;
    var g = out.byGuid[s];
    ['regular', 'playoff', 'consolation'].forEach(function (k) {
      var b = g[k], decided = b.w + b.l + b.t;
      b.winPct = decided ? (b.w + 0.5 * b.t) / decided : null;
      b.ppg = b.games ? b.pf / b.games : null;
      b.pf = Math.round(b.pf * 100) / 100;
      b.pa = Math.round(b.pa * 100) / 100;
      if (b.ppg !== null) b.ppg = Math.round(b.ppg * 100) / 100;
    });
    var yrs = 0, k2;
    for (k2 in g.seasons) if (g.seasons.hasOwnProperty(k2)) yrs++;
    g.seasonCount = yrs;
    delete g.seasons;
  }
  return out;
}

/* Baseline fields that stay hand-kept: same shapes listHistory_ serves, so the page can
   treat both feeds alike. */
function waHistBaselineRow_(guid, f) {
  var seasons = f.ps || [];
  var finishes = seasons.map(function (s) { return s[6]; })
                        .filter(function (x) { return typeof x === 'number'; });
  var avgFinish = finishes.length
    ? finishes.reduce(function (a, b) { return a + b; }, 0) / finishes.length : null;
  var bestPick = null, topDraftPicks = [];
  if (f.bd && f.bd.length) {
    var top = f.bd[0];
    bestPick = { player: top.pl, year: top.y, round: top.rd, points: top.pts, ppg: top.ppg };
    topDraftPicks = f.bd.slice(0, 3).map(function (p) {
      return { player: p.pl, year: p.y, round: p.rd, points: p.pts, ppg: p.ppg };
    });
  }
  return { guid: guid, name: f.fr, championships: f.ch, championshipYears: f.chY || [],
           avgFinish: avgFinish, bestPick: bestPick, topDraftPicks: topDraftPicks,
           baselineSeasons: seasons.length };
}

function waHistBuild_() {
  var history = getLeagueHistory_();
  if (!history) return { ok: false, error: 'History data not available' };
  var thisSeason = Number(ESPN_SEASON) || (new Date()).getFullYear();

  var sh = waH2hSheet_();
  var vals = sh.getDataRange().getValues();
  var agg = waHistAggregate_(vals, thisSeason);

  var rows = [], derivedCount = 0;
  Object.keys(history).forEach(function (guid) {
    var row = waHistBaselineRow_(guid, history[guid]);
    var d = agg.byGuid[guid];
    if (d && d.regular.games) {
      derivedCount++;
      row.source = 'espn';
      row.regular = d.regular;
      row.playoff = d.playoff;
      row.consolation = d.consolation;
      row.seasons = d.seasonCount;
    } else {
      /* No log rows for this franchise. Serve the hand-kept regular season and say so;
         never invent a playoff line. */
      var f = history[guid];
      row.source = 'baseline';
      row.regular = { w: f.w, l: f.l, t: f.t || 0, games: (f.w || 0) + (f.l || 0) + (f.t || 0),
                      pf: f.pf, pa: null, winPct: f.wp, ppg: f.ppg };
      row.playoff = null;
      row.consolation = null;
      row.seasons = row.baselineSeasons;
    }
    /* Legacy fields, so anything still reading listHistory_'s shape keeps working. */
    row.wins = row.regular.w; row.losses = row.regular.l; row.ties = row.regular.t;
    row.winPct = row.regular.winPct; row.pointsFor = row.regular.pf; row.ppg = row.regular.ppg;
    rows.push(row);
  });

  /* Career win% (regular season), then regular-season wins as the tiebreaker. */
  rows.sort(function (a, b) {
    var pa = a.regular.winPct === null ? -1 : a.regular.winPct;
    var pb = b.regular.winPct === null ? -1 : b.regular.winPct;
    return (pb - pa) || (b.regular.w - a.regular.w);
  });

  var book = waHistRecords_(vals, thisSeason);
  var departed = waHistDeparted_(vals, history);
  return {
    ok: true,
    updated: (new Date()).toISOString(),
    season: thisSeason,
    throughWeek: agg.throughWeek,
    derived: derivedCount,
    franchises: rows,
    records: book.records,
    departed: departed
  };
}

function waHistoryLive_(e) {
  var cache = CacheService.getScriptCache();
  var fresh = e && e.parameter && e.parameter.refresh;
  if (!fresh) {
    var hit = cache.get(WA_HIST_CACHE);
    if (hit) { try { return jsonOut_(JSON.parse(hit)); } catch (ig) {} }
  }
  var payload;
  try { payload = waHistBuild_(); }
  catch (err) { return jsonOut_({ ok: false, error: String(err) }); }
  var body = JSON.stringify(payload);
  if (payload.ok && body.length < 92000) cache.put(WA_HIST_CACHE, body, WA_HIST_TTL);
  return jsonOut_(payload);
}

/* ---------------------------------------------------------------------------
 * previewHistoryReconcile() — the acceptance gate. Prints derived 2019..last-completed
 * regular season beside the hand-kept LEAGUE_HISTORY_JSON record, per franchise, and flags
 * every disagreement. Read it before the page switches over.
 * ------------------------------------------------------------------------ */
function previewHistoryReconcile() {
  var history = getLeagueHistory_();
  if (!history) { Logger.log('LEAGUE_HISTORY_JSON missing'); return null; }
  var thisSeason = Number(ESPN_SEASON) || (new Date()).getFullYear();
  var vals = waH2hSheet_().getDataRange().getValues();
  var cols = waH2hCols_(vals[0]);
  /* Completed seasons only, so the comparison is like for like with the baseline. */
  var past = [vals[0]], i;
  for (i = 1; i < vals.length; i++) if (Number(vals[i][cols.season]) < thisSeason) past.push(vals[i]);
  var agg = waHistAggregate_(past, thisSeason);

  var lines = [], agree = 0, differ = 0;
  Object.keys(history).forEach(function (guid) {
    var f = history[guid], d = agg.byGuid[guid];
    var was = f.w + '-' + f.l + (f.t ? '-' + f.t : '');
    if (!d) { differ++; lines.push('NO LOG  ' + f.fr + '   sheet ' + was); return; }
    var now = d.regular.w + '-' + d.regular.l + (d.regular.t ? '-' + d.regular.t : '');
    var po = d.playoff.w + '-' + d.playoff.l + (d.playoff.t ? '-' + d.playoff.t : '');
    var co = d.consolation.w + '-' + d.consolation.l;
    if (was === now) agree++; else differ++;
    lines.push((was === now ? 'same    ' : 'DIFF    ') + f.fr + '   sheet ' + was
               + '   derived reg ' + now + '   playoff ' + po + '   consolation ' + co);
  });
  Logger.log('=== previewHistoryReconcile (regular season, completed seasons) ===');
  Logger.log('agree: ' + agree + '   differ: ' + differ);
  Logger.log(lines.join('\n'));
  return { agree: agree, differ: differ };
}

/* ===========================================================================
 * RECORD BOOK — derived from the same H2HLog, so it moves with the weekly sync.
 *
 * Which games count:
 *   single-game records   regular season + playoffs (playoff ones tagged). Consolation excluded,
 *                          same rule as the career table.
 *   streaks               regular season only, chronological ACROSS seasons. A tie ends a streak.
 *   season records        regular season, COMPLETED seasons only (a partial season would
 *                          trivially own "fewest points").
 *   playoff leaderboards  winners bracket. A bye counts as an appearance, not a game.
 * A record shared by several franchises lists every holder (capped at 3, with the full count).
 * isNew: set in the latest final week of the current season, or an active streak extended then.
 * Pure function — no services — so it is testable off-platform.
 * ======================================================================== */
function waHistRecords_(vals, thisSeason) {
  var out = { latest: null, records: [] };
  if (!vals || vals.length < 2) return out;
  var cols = waH2hCols_(vals[0]);
  var hasTier = cols[WA_HIST_TIER] !== undefined;
  var games = [], appear = {}, i;

  for (i = 1; i < vals.length; i++) {
    var r = vals[i];
    var ga = String(r[cols.guid_a] || ''), gb = String(r[cols.guid_b] || '');
    var tierRaw = hasTier ? String(r[cols.tier] || '') : '';
    var cat;
    if (tierRaw) cat = waHistCategory_(tierRaw);
    else {
      var po = r[cols.playoff] === true || String(r[cols.playoff]).toLowerCase() === 'true';
      if (po) continue;                        /* untagged playoff row: unknowable bracket */
      cat = 'regular';
    }
    var season = Number(r[cols.season]), week = Number(r[cols.week]);
    if (!ga || !gb) {                          /* a bye: an appearance, never a game */
      if (cat === 'playoff' && (ga || gb)) appear[(ga || gb) + '|' + season] = ga || gb;
      continue;
    }
    if (cat === 'consolation') continue;
    if (cat === 'playoff') { appear[ga + '|' + season] = ga; appear[gb + '|' + season] = gb; }
    games.push({ season: season, week: week, playoff: cat === 'playoff', a: ga, b: gb,
                 sa: Number(r[cols.score_a]) || 0, sb: Number(r[cols.score_b]) || 0,
                 wg: String(r[cols.winner_guid] || '') });
    if (season === thisSeason && (!out.latest || week > out.latest.week)) {
      out.latest = { season: season, week: week };
    }
  }
  games.sort(function (x, y) { return (x.season - y.season) || (x.week - y.week); });

  function isLatest(season, week) {
    return !!(out.latest && season === out.latest.season && week === out.latest.week);
  }
  function round2(x) { return Math.round(x * 100) / 100; }

  /* Every game seen from both sides. */
  var perfs = [];
  games.forEach(function (g) {
    var resA = g.wg === g.a ? 'W' : (g.wg === g.b ? 'L' : 'T');
    var resB = resA === 'W' ? 'L' : (resA === 'L' ? 'W' : 'T');
    perfs.push({ guid: g.a, opp: g.b, pts: g.sa, oppPts: g.sb, res: resA,
                 season: g.season, week: g.week, playoff: g.playoff });
    perfs.push({ guid: g.b, opp: g.a, pts: g.sb, oppPts: g.sa, res: resB,
                 season: g.season, week: g.week, playoff: g.playoff });
  });

  /* Keep every entry tied for the best value. dir: 1 = highest wins, -1 = lowest wins. */
  function best(list, valFn, dir) {
    var top = null, hits = [];
    list.forEach(function (e) {
      var v = valFn(e);
      if (v === null || v === undefined || isNaN(v)) return;
      v = round2(v);
      if (top === null || (dir > 0 ? v > top : v < top)) { top = v; hits = [e]; }
      else if (v === top) hits.push(e);
    });
    return { value: top, entries: hits };
  }
  function push(key, group, label, kind, res) {
    if (res.value === null) return;
    var isNew = false;
    res.entries.forEach(function (e) {
      if (e.newFlag !== undefined ? e.newFlag : isLatest(e.season, e.week)) isNew = true;
    });
    out.records.push({ key: key, group: group, label: label, kind: kind, value: res.value,
                       total: res.entries.length, entries: res.entries.slice(0, 3), isNew: isNew });
  }

  /* ---- single game ---- */
  push('high_score', 'Single game', 'Highest score', 'game',
       best(perfs, function (p) { return p.pts; }, 1));
  push('low_score', 'Single game', 'Lowest score', 'game',
       best(perfs, function (p) { return p.pts > 0 ? p.pts : null; }, -1));
  var winners = perfs.filter(function (p) { return p.res === 'W'; });
  push('blowout', 'Single game', 'Biggest blowout', 'margin',
       best(winners, function (p) { return p.pts - p.oppPts; }, 1));
  push('closest', 'Single game', 'Closest game', 'margin',
       best(winners, function (p) { return p.pts - p.oppPts; }, -1));
  push('most_in_loss', 'Single game', 'Most points in a loss', 'game',
       best(perfs.filter(function (p) { return p.res === 'L'; }), function (p) { return p.pts; }, 1));
  push('fewest_in_win', 'Single game', 'Fewest points in a win', 'game',
       best(winners, function (p) { return p.pts; }, -1));

  /* ---- streaks (regular season, across seasons) ---- */
  var seq = {}, playedThisSeason = {};
  perfs.forEach(function (p) {
    if (p.playoff) return;
    (seq[p.guid] = seq[p.guid] || []).push(p);
    if (p.season === thisSeason) playedThisSeason[p.guid] = true;
  });
  var runs = [];
  Object.keys(seq).forEach(function (g) {
    var s = seq[g], cur = null, j;
    for (j = 0; j < s.length; j++) {
      if (cur && cur.res === s[j].res) { cur.length++; cur.end = { season: s[j].season, week: s[j].week }; }
      else {
        if (cur) runs.push(cur);
        cur = { guid: g, res: s[j].res, length: 1,
                start: { season: s[j].season, week: s[j].week },
                end: { season: s[j].season, week: s[j].week } };
      }
    }
    if (cur) { cur.active = !!playedThisSeason[g]; runs.push(cur); }
  });
  runs.forEach(function (rn) {
    rn.season = rn.end.season; rn.week = rn.end.week;
    rn.newFlag = !!(rn.active && isLatest(rn.end.season, rn.end.week));
  });
  push('win_streak', 'Streaks', 'Longest win streak', 'streak',
       best(runs.filter(function (x) { return x.res === 'W'; }), function (x) { return x.length; }, 1));
  push('loss_streak', 'Streaks', 'Longest losing streak', 'streak',
       best(runs.filter(function (x) { return x.res === 'L'; }), function (x) { return x.length; }, 1));
  push('active_win_streak', 'Streaks', 'Longest active win streak', 'streak',
       best(runs.filter(function (x) { return x.res === 'W' && x.active; }),
            function (x) { return x.length; }, 1));

  /* ---- seasons (regular season, completed only) ---- */
  var bySeason = {};
  perfs.forEach(function (p) {
    if (p.playoff || p.season >= thisSeason) return;
    var k = p.guid + '|' + p.season;
    var b = bySeason[k] || (bySeason[k] = { guid: p.guid, season: p.season, w: 0, l: 0, t: 0, pf: 0, newFlag: false });
    if (p.res === 'W') b.w++; else if (p.res === 'L') b.l++; else b.t++;
    b.pf += p.pts;
  });
  var seasons = Object.keys(bySeason).map(function (k) {
    var b = bySeason[k], n = b.w + b.l + b.t;
    b.winPct = n ? (b.w + 0.5 * b.t) / n : null;
    b.pf = round2(b.pf);
    return b;
  });
  push('best_season', 'Seasons', 'Best regular season', 'season',
       best(seasons, function (b) { return b.winPct === null ? null : b.winPct * 1000 + b.w; }, 1));
  push('worst_season', 'Seasons', 'Worst regular season', 'season',
       best(seasons, function (b) { return b.winPct === null ? null : b.winPct * 1000 + b.w; }, -1));
  push('most_pf_season', 'Seasons', 'Most points in a season', 'season_pts',
       best(seasons, function (b) { return b.pf; }, 1));
  push('fewest_pf_season', 'Seasons', 'Fewest points in a season', 'season_pts',
       best(seasons, function (b) { return b.pf; }, -1));

  /* ---- playoff leaderboards: top 3, not just the leader ---- */
  function leaderboard(key, label, counts) {
    var list = Object.keys(counts).map(function (g) { return { guid: g, count: counts[g], newFlag: false }; });
    list.sort(function (x, y) { return y.count - x.count; });
    if (!list.length) return;
    out.records.push({ key: key, group: 'Playoffs', label: label, kind: 'count',
                       value: list[0].count, total: list.length, entries: list.slice(0, 3), isNew: false });
  }
  var apps = {}, pw = {};
  Object.keys(appear).forEach(function (k) { var g = appear[k]; apps[g] = (apps[g] || 0) + 1; });
  perfs.forEach(function (p) { if (p.playoff && p.res === 'W') pw[p.guid] = (pw[p.guid] || 0) + 1; });
  leaderboard('playoff_apps', 'Most playoff appearances', apps);
  leaderboard('playoff_wins', 'Most playoff wins', pw);

  return out;
}

/* ---------------------------------------------------------------------------
 * waHistDeparted_ — every member GUID in the log that is NOT a current franchise, with the
 * team name it last played under, every name it used, and its first/last season. Names come
 * from the name_a/name_b columns (as ESPN reported them that season). Pure function.
 * ------------------------------------------------------------------------ */
function waHistDeparted_(vals, history) {
  var out = {};
  if (!vals || vals.length < 2) return out;
  var cols = waH2hCols_(vals[0]);
  if (cols[WA_HIST_NAME_A] === undefined) return out;
  var i, sides = [['guid_a', 'name_a'], ['guid_b', 'name_b']];
  for (i = 1; i < vals.length; i++) {
    var season = Number(vals[i][cols.season]), k;
    for (k = 0; k < 2; k++) {
      var g = String(vals[i][cols[sides[k][0]]] || '');
      if (!g || (history && history[g])) continue;
      var nm = String(vals[i][cols[sides[k][1]]] || '').trim();
      var d = out[g] || (out[g] = { name: '', nameSeason: 0, names: [], first: season, last: season });
      if (season < d.first) d.first = season;
      if (season > d.last) d.last = season;
      if (nm) {
        if (season >= d.nameSeason) { d.name = nm; d.nameSeason = season; }
        if (d.names.indexOf(nm) < 0) d.names.push(nm);
      }
    }
  }
  for (var g2 in out) if (out.hasOwnProperty(g2)) delete out[g2].nameSeason;
  return out;
}
