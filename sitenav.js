/* ============================================================================
 * sitenav.js — the shared nav strip AND the identity menu, for every page.
 * ----------------------------------------------------------------------------
 * WHAT CHANGED (2026-08-06) AND WHY
 *
 * The bar used to mix four different kinds of thing, all wearing the same pill:
 *   1. league content tabs      2. destinations (Draftboard, Commish)
 *   3. account (team name, My Profile, log out — three separate pills)
 *   4. a preference (Colorblind mode) — which, filled bright yellow, was the
 *      LOUDEST element on the bar despite being a set-once toggle. It visually
 *      outranked the Draftboard three weeks before the draft.
 *
 * On a phone that was 11 pills wrapping into ~5 rows, on a page whose whole job
 * is to show you a board.
 *
 * Now: everything ABOUT THE SITE is in the nav. Everything ABOUT YOU is behind
 * one identity chip — the standard account-avatar pattern, so it needs no
 * explaining. Colorblind mode lives in that menu under "View options".
 *
 * On a phone the nav collapses into a sheet behind a ☰ button, so the header is
 * one row: brand + chip. That is the "maximize the screen" requirement.
 *
 * THE THREE CONSTRAINTS THIS FILE LIVES UNDER (all learned the hard way)
 *
 *   - The shell's <nav> is HARDCODED and its inline script binds
 *     `nav button[data-tab]`. Extend it; never rebuild it. (gotcha 33-B)
 *     The shell is board.html since the 2026-08-16 root swap; it was index.html
 *     before. Nothing in this file may spell that name inline — see SHELL.
 *   - The injected strip is a `div role="navigation"`, NOT a <nav>. auth.js
 *     parks its sign-out chip in `querySelector('nav') || .hdr-right`, so a real
 *     <nav> races it. (gotcha 15)
 *   - Header height is published as --hdr-h from a MEASUREMENT. Never a pixel
 *     constant — the draft board sizes its board pane and sticky sidebar off it,
 *     and two hardcoded 96px constants broke silently last time. (gotcha 33-A)
 *
 * The identity chip ABSORBS auth.js's chip rather than layering over it: auth.js
 * still builds `#wpial-chip`, we hide it and read `WPIAL_USER` ourselves. Trying
 * to stop auth.js from building it would mean editing the auth flow, which is
 * the one thing that must not break on draft night.
 *
 * ES5 only.
 * ==========================================================================*/
(function () {
  'use strict';

  /* ---------------------------------------------------------------------
   * 1. The nav. One source of truth, shared by every page.
   *    `tab`  — section id on the SHELL page (null for a standalone page)
   *    `page` — where the link points
   * ------------------------------------------------------------------ */
  /* THE SHELL IS A MOVING TARGET. It was index.html until the 2026-08-16 root swap;
     it is board.html now. Every `tab` entry below points at whichever page carries
     the hardcoded `nav button[data-tab]` bar, so name it ONCE.

     This constant is why the swap broke: the six tab entries were spelled
     'index.html' inline, so after the rename they aimed the paper's own nav at the
     paper — six chips reloading the front page with a dead hash. Renaming the shell
     again is now one line, not nine. */
  var SHELL = 'board.html';
  /* Rosters and Round Values is a PRE-DRAFT surface. It shows 2026 keeper round
     values and it is where owners declare keepers; once the draft has run, both are
     history and the numbers on it are last season's. Bryan, 2026-08-06: it "will go
     away after the draft, just hide it" — it comes back populated with end-of-year
     ESPN rosters for the next keeper session, so this hides the tab rather than
     deleting the section or its data.

     Change this one constant to move the date. It is 6am Mountain the morning after
     the draft, deliberately NOT the draft start time: hiding the tab out from under
     someone mid-draft, while the board is live, is worse than a day of staleness.

     It hides BOTH the nav entry and the section — an orphaned #rosters link landing
     on stale round values is the failure this is meant to prevent, and a hidden nav
     item alone would leave every bookmark pointing at exactly that. */
  /* RETIRED OUTRIGHT — a flag, not a timer.
     Bryan asked for this tab gone five separate times on draft night. It was on a
     timestamp compare (`Date.now() >= ROSTERS_RETIRE_AT`), and a timestamp has two ways to
     be wrong that a boolean does not: it trusts the VIEWER'S clock, and it hides the fact
     that a deploy has not reached someone yet — a stale cached copy of this file keeps its
     own old date and looks perfectly current, because the rest of the nav is right.

     That is exactly what happened: a browser holding the previous commit's sitenav.js had
     the new Draft Results entry AND the old 6am date, so the tab stayed up and the deploy
     looked broken. Nothing about "is this tab retired" needs to be computed at runtime.

     FOR THE 2027 KEEPER SESSION: set this back to false. That is the whole operation.
     It still gates BOTH the nav entry and the #rosters section — one switch, deliberately,
     because a hidden tab whose section still renders leaves every bookmark pointing at
     stale round values, which is the failure this was built to prevent. */
  var ROSTERS_RETIRED = true;
  function rostersRetired() { return ROSTERS_RETIRED; }

  var NAV = [
    /* League News IS the paper. It used to be index.html#board — the Gelly feed with
       the insider card on top — and press.html now carries both: the edition as the
       stage, that same live feed as the rail. Two nav items called League News would
       be worse than either name alone, so this maps rather than adds.

       CONSEQUENCE, deliberately taken: validTabs() is derived from the entries that
       have a `tab`, so 'board' leaves it and an old board.html#board bookmark falls
       through to the default tab — the same graceful degradation `rosters` takes via
       `retires`. Nothing is lost: the feed those bookmarks were for is on this page,
       in the rail, live. (2026-08-20: the shell's own Gelly Feed tab and its #board
       section were removed outright — Bryan's call, "Gelly is now in League News" —
       so board.html#board now falls through to the shell's default tab, Rosters.)

       Note after the root swap: a bookmark saved as `index.html#board` BEFORE the swap
       no longer reaches the shell at all — index.html is the paper now, and it has no
       tabs to fall through to. That is the intended landing, not a regression: the feed
       is on the paper, in the rail. */
    { tab: null,         page: 'index.html',      label: 'League News',
      title: 'The Dispatch — the edition, standings, top scorers, the waiver wire and Gelly\'s column' },
    /* Post-draft this points at the RESULTS, not the instrument. draftboard.html is a
       drafting tool — Firebase-backed shared state, a clock, auto-pick, mock mode — and
       after the draft none of that is what an owner wants. It also reads a subtree the
       runbook says to WIPE (seed -> draft -> mirror -> wipe), so a nav item aimed at it
       degrades to an empty board the moment that cleanup runs.

       draft-results.html is static and baked into the repo: no backend, no feed, nothing
       to go stale. The board itself is still at draftboard.html for anyone with the URL,
       and this entry points back there next August. */
    /* Special Edition, Week 14 2026: the playoff picture and Worm Watch. Static, like
       draft-results — an edition, not a feed. Retire this entry once the playoffs start. */
    { tab: null,         page: 'playoffs.html',   label: 'Playoff Picture',
      title: 'Special Edition — every path to the playoffs and the worm, entering Week 14' },
    { tab: null,         page: 'draft-results.html', label: 'Draft Results',
      title: 'The final 2026 keeper draft board — all 16 rounds, read-only, as entered in ESPN' },
    { tab: 'rosters',    page: SHELL,             label: 'Rosters and Round Values',
      title: 'Every roster with its 2026 keeper round values — declare your keepers here',
      retires: true },
    { tab: null,         page: 'roster.html',     label: 'Depth Chart',
      title: 'Your team by position after the draft — starters, flex and bench' },
    { tab: 'schedule',   page: SHELL,             label: '2026 NFL Schedule' },
    { tab: 'scoreboard', page: SHELL,             label: 'Scoreboard' },
    { tab: 'standings',  page: SHELL,             label: 'Standings' },
    /* Reference, not week-to-week. Bryan, 2026-08-06: both go after Standings —
       they are the things you look up once, not the things you check on Sunday. */
    { tab: 'rules',      page: SHELL,             label: 'Rules',
      title: 'Keeper rules and the league constitution' },
    { tab: 'history',    page: SHELL,             label: 'League History' }
  ];

  /* Keepers is deliberately NOT a nav item. Keeper declaration lives inside
     Rosters and Round Values, on the roster card it belongs to — the decision
     and the data it depends on are the same screen. A separate Keepers tab
     would have shown the same cards twice. */

  function navItems() {
    return NAV.filter(function (it) { return !(it.retires && rostersRetired()); });
  }

  /* A retired tab leaves VALID_TABS too, so an old #rosters bookmark falls through
     to the default tab instead of activating a section that is no longer rendered. */
  function validTabs() {
    return navItems().filter(function (it) { return it.tab; }).map(function (it) { return it.tab; });
  }

  /* Commish and My Profile are NOT in NAV any more — they moved into the
     identity menu. matchup.html and roster.html were never in it: you arrive
     from a scoreboard card or a standings row. roster.html is now in it, as
     Depth Chart, because it finally has a name that means something to an owner. */

  function currentPage() {
    var p = (location.pathname || '').toLowerCase();
    /* draft-results BEFORE draftboard. Neither string contains the other, so the order
       is not load-bearing today — but this whole function is a substring ladder and the
       one thing it has already got wrong (press.html) was a page that fell through to
       index.html and lost its highlight. 'draft-results' matches nothing else below:
       it has no 'board', no 'roster', no 'dashboard' in it. */
    if (p.indexOf('playoffs') !== -1) return 'playoffs.html';
    if (p.indexOf('draft-results') !== -1) return 'draft-results.html';
    if (p.indexOf('draftboard') !== -1) return 'draftboard.html';
    if (p.indexOf('dashboard') !== -1) return 'dashboard.html';
    /* Root swap (2026-08-16): board.html is the old shell. This MUST sit after both
       draftboard and dashboard — 'draftboard' and 'dashboard' both contain 'board' as a
       substring, so testing board.html first would misclassify either of those pages. */
    if (p.indexOf('board') !== -1) return 'board.html';
    if (p.indexOf('profile') !== -1) return 'profile.html';
    if (p.indexOf('matchup') !== -1) return 'matchup.html';
    if (p.indexOf('roster') !== -1) return 'roster.html';
    /* press.html USED TO FALL THROUGH to index.html, and that one line cost the paper
       its entire navigation — see the init() note below. currentPage() is also what
       marks the current chip, so without this the paper highlighted the wrong entry.
       press.html is now just the redirect stub, but keep this so a stray reference to
       it (mid-redirect, or a cached tab) still highlights League News, not the shell. */
    if (p.indexOf('press') !== -1) return 'press.html';
    return 'index.html';
  }

  function user() {
    try {
      return window.WPIAL_USER ||
             (window.WPIAL_AUTH && window.WPIAL_AUTH.user && window.WPIAL_AUTH.user()) || null;
    } catch (e) { return null; }
  }

  function isCommish() {
    var u = user();
    return !!(u && (u.is_commish === true || String(u.is_commish).toLowerCase() === 'true'));
  }

  function teamName() {
    var u = user();
    if (!u) return '';
    /* Resolve through the franchise registry, never off a raw name: ESPN names
       drift hourly and one of them ships with a trailing space. */
    try {
      if (u.fid && window.WPIAL_FX && window.WPIAL_FX.canon) return window.WPIAL_FX.canon(u.fid);
    } catch (e) {}
    return u.team || u.canon || '';
  }

  /* Initials for the avatar. "THE Vagitarians" -> TV, "G. O. A. T." -> GO.
     Falls back to a glyph rather than rendering an empty circle — the chip has
     to look like something before identity lands. */
  function initials() {
    var n = teamName();
    if (!n) return '';
    var words = n.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------------------------------------------------------------------
   * 2. Styles
   * ------------------------------------------------------------------ */
  function injectStyles() {
    if (document.getElementById('siteNavCss')) return;
    var css = document.createElement('style');
    css.id = 'siteNavCss';
    css.textContent = [
      /* ---- the strip ---- */
      /* `padding` in full, not `padding-top`, and the two extra resets: board.html
         carries its own `nav{justify-content:center;flex-wrap:wrap;padding:14px 10px;
         border-bottom:...}` and init() ADOPTS that element as #siteNav. Setting only
         padding-top left the other three sides and the bottom border coming from that
         page rule, so the same strip was a centred, wrapping, bottom-bordered bar
         there and a left-aligned scrolling one everywhere else. Stated at the base
         rule (not `nav#siteNav`) on purpose — the phone block below overrides
         flex-wrap at this same specificity and must keep winning on source order. */
      '#siteNav{width:100%;display:flex;gap:6px;align-items:center;padding:8px 0 0;',
      '  justify-content:flex-start;flex-wrap:nowrap;border-bottom:0;',
      '  margin-top:6px;border-top:1px solid var(--line);overflow-x:auto;',
      '  -webkit-overflow-scrolling:touch;scrollbar-width:none;}',
      '#siteNav::-webkit-scrollbar{display:none;}',
      '#siteNav a{flex:0 0 auto;background:none;border:1px solid var(--line);',
      '  color:var(--text);padding:5px 12px;border-radius:20px;font-size:12.5px;',
      '  text-decoration:none;white-space:nowrap;font-family:"Barlow",sans-serif;',
      '  transition:border-color .12s ease,color .12s ease;}',
      '#siteNav a:hover{border-color:var(--accent);color:var(--accent2,var(--accent));}',
      '#siteNav a.here{background:var(--accent);border-color:var(--accent);',
      '  color:var(--accent-ink,#14110a);font-weight:700;cursor:default;}',
      '#siteNav a.here:hover{color:var(--accent-ink,#14110a);}',

      /* ---- the shell's hardcoded bar (board.html) ----
         board.html ships its own <nav> of <button>s and init() adopts it as #siteNav
         instead of building a strip, so every `#siteNav a` rule above matched NOTHING
         there and the page's `nav button` rules dressed the bar instead: a different
         font (system, not Barlow), 13px not 12.5px, 8px/14px padding not 5px/12px.
         Five of the eight tabs live on that page, so most of the site was wearing the
         other look.

         Restated on the button selector at id specificity, which beats board.html's
         `nav button` (0,0,2) and `nav button.active` (0,1,2) without that page having
         to change — the shell keeps a sane bar if this file ever fails to load.

         CHILD combinator, deliberately. auth.js parks its sign-out chip in
         `nav || .hdr-right`, so `#wpial-chip` and the <button>log out</button> inside
         it are DESCENDANTS of this bar. It is display:none today (hidden a few rules
         down), so a descendant selector styles nothing visible — but it would dress
         that button as a nav tab the moment the chip is ever unhidden. */
      '#siteNav > button{flex:0 0 auto;background:none;border:1px solid var(--line);',
      '  color:var(--text);padding:5px 12px;border-radius:20px;font-size:12.5px;',
      '  font-family:"Barlow",sans-serif;font-weight:400;line-height:normal;',
      '  white-space:nowrap;cursor:pointer;',
      '  transition:border-color .12s ease,color .12s ease;}',
      '#siteNav > button:hover{border-color:var(--accent);color:var(--accent2,var(--accent));}',
      /* `.active` is the shell's word for what the strip calls `.here`. One look. */
      '#siteNav > button.active{background:var(--accent);border-color:var(--accent);',
      '  color:var(--accent-ink,#14110a);font-weight:700;cursor:default;}',
      '#siteNav > button.active:hover{color:var(--accent-ink,#14110a);}',

      /* ---- the identity chip ---- */
      /* The slot owns the alignment. #wpialId must NOT carry margin-left:auto —
         see the note on menuHost(). */
      '#snHdrSlot{display:flex;align-items:center;gap:7px;margin-left:auto;flex:0 0 auto;}',
      '#wpialId{position:relative;flex:0 0 auto;}',
      '#wpialIdBtn{display:inline-flex;align-items:center;gap:8px;background:none;',
      '  border:1px solid var(--line);border-radius:22px;padding:4px 10px 4px 4px;',
      '  color:var(--text);font:inherit;font-size:12.5px;cursor:pointer;max-width:230px;}',
      '#wpialIdBtn:hover{border-color:var(--accent);}',
      '#wpialIdBtn:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}',
      '#wpialIdBtn .av{width:26px;height:26px;border-radius:50%;flex:0 0 auto;',
      '  display:flex;align-items:center;justify-content:center;font-weight:700;font-size:10.5px;',
      '  letter-spacing:.5px;border:1.5px solid var(--accent);color:var(--accent);}',
      '#wpialIdBtn .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;}',
      /* The colorblind marker on the chip. It exists so that turning the mode on
         inside a menu does not feel like it vanished — the state stays visible
         from the outside. */
      '#wpialIdBtn .cb{flex:0 0 auto;font-size:11px;}',
      '#wpialIdBtn .ca{flex:0 0 auto;font-size:9px;color:var(--muted);}',

      /* ---- the dropdown ---- */
      '#wpialIdMenu{position:absolute;right:0;top:calc(100% + 6px);z-index:2147482000;',
      '  min-width:236px;background:var(--panel,var(--card));border:1px solid var(--line);',
      '  border-radius:12px;box-shadow:0 18px 44px rgba(0,0,0,.5);padding:6px;display:none;}',
      '#wpialIdMenu.open{display:block;}',
      '#wpialIdMenu .hd{display:flex;gap:9px;align-items:center;padding:8px 9px 10px;',
      '  border-bottom:1px solid var(--line);margin-bottom:5px;}',
      '#wpialIdMenu .hd .av{width:34px;height:34px;border-radius:50%;flex:0 0 auto;',
      '  display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;',
      '  border:2px solid var(--accent);color:var(--accent);}',
      /* Both are spans inside one wrapper, so they need display:block or the team
         name and the owner line run together as "Bijan MustardBryan". */
      '#wpialIdMenu .hd .t{display:block;font-weight:700;font-size:13.5px;line-height:1.2;}',
      '#wpialIdMenu .hd .s{display:block;font-size:11.5px;color:var(--muted);margin-top:2px;}',
      '#wpialIdMenu .grp{font-size:9.5px;letter-spacing:1.3px;text-transform:uppercase;',
      '  color:var(--muted);padding:8px 10px 4px;}',
      '#wpialIdMenu a,#wpialIdMenu button.mi{display:flex;width:100%;align-items:center;gap:8px;',
      '  box-sizing:border-box;background:none;border:0;text-align:left;color:var(--text);',
      '  font:inherit;font-size:13px;padding:8px 10px;border-radius:7px;cursor:pointer;',
      '  text-decoration:none;}',
      '#wpialIdMenu a:hover,#wpialIdMenu button.mi:hover{background:rgba(255,255,255,.06);}',
      '#wpialIdMenu a:focus-visible,#wpialIdMenu button.mi:focus-visible{',
      '  outline:2px solid var(--accent);outline-offset:-2px;}',
      '#wpialIdMenu .sep{height:1px;background:var(--line);margin:5px 2px;}',
      '#wpialIdMenu .sw{margin-left:auto;width:32px;height:18px;border-radius:99px;',
      '  background:var(--line);position:relative;flex:0 0 auto;transition:background .15s;}',
      '#wpialIdMenu .sw i{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;',
      '  background:var(--muted);transition:transform .15s,background .15s;}',
      '#wpialIdMenu .mi.on .sw{background:var(--accent);}',
      '#wpialIdMenu .mi.on .sw i{transform:translateX(14px);background:var(--accent-ink,#14110a);}',
      /* The switch is never the only signal — the row carries ON/OFF as a word. */
      '#wpialIdMenu .st{margin-left:auto;font-size:10.5px;letter-spacing:.8px;color:var(--muted);}',
      '#wpialIdMenu .mi.on .st{color:var(--accent);font-weight:700;}',
      '#wpialIdMenu select{margin-left:auto;background:var(--panel2,var(--panel));',
      '  border:1px solid var(--line);color:var(--text);border-radius:6px;padding:3px 6px;',
      '  font:inherit;font-size:12px;max-width:120px;}',
      '#wpialIdMenu .danger{color:var(--muted);}',

      /* auth.js builds its own sign-out chip and parks it in `nav || .hdr-right`,
         and floats it to the top-left corner when it cannot find either. The
         identity menu says all of that now. Hide it in CSS rather than in JS:
         auth.js builds it on its own schedule, so a JS hide is a race we would
         lose intermittently — and did, in the first screenshot pass. */
      '#wpial-chip{display:none !important;}',

      /* ---- the host we create on index.html ----
         Absolutely positioned so the page's centred title is left exactly as it
         was on desktop. The header is the positioning context. */
      'body > header{position:relative;}',
      '#snHdrSlot.sn-float{position:absolute;right:14px;top:10px;margin-left:0;z-index:2;}',
      /* Reserve the space the pinned slot occupies so the brand can never run under it. */
      'body > header:has(> #snHdrSlot.sn-float){padding-right:190px;}',

      /* ---- the mobile menu button ---- */
      '#siteNavBurger{display:none;align-items:center;gap:7px;background:none;',
      '  border:1px solid var(--line);border-radius:20px;padding:5px 11px;color:var(--text);',
      '  font:inherit;font-size:12.5px;cursor:pointer;flex:0 0 auto;}',
      '#siteNavBurger:hover{border-color:var(--accent);}',

      /* ---- phones: header becomes one row, nav becomes a sheet ----
         This is the whole point of the change. Everything below reclaims
         vertical space on the surface where there is least of it. */
      '@media (max-width:760px){',
      '  #siteNavBurger{display:inline-flex;}',
      /* VISIBLE BY DEFAULT. This was collapsed-by-default for one commit and that was
         wrong: on a site people open a few times a year, a nav hidden behind a glyph
         is a confusion tax paid by everyone, every visit, to buy back header height
         that only matters on one screen on one day. Bryan, 2026-08-06: "on mobile,
         menu items should be displayed, ability to hide for draft, dont want people
         getting confused."
         The hide is now an opt-in the owner chooses — and it sticks, so someone who
         collapses it on draft morning stays collapsed. */
      '  #siteNav{display:flex;flex-wrap:wrap;overflow:visible;gap:7px;padding-top:9px;}',
      '  #siteNav.nav-collapsed{display:none;}',
      '  #siteNav a,#siteNav > button{padding:7px 12px;font-size:13px;}',   /* bigger tap targets */
      '  #wpialIdBtn{max-width:150px;}',
      '  #wpialIdBtn .nm{display:none;}',                      /* avatar carries it; the menu spells it out */
      '  #wpialIdMenu{min-width:0;width:min(84vw,300px);}',
      /* index.html's own header is a centred 28px title plus a subtitle and 28px
         of padding — about 100px of chrome before anything useful. Compress it
         rather than rebuilding the markup, which would risk its tab bindings. */
      /* Title goes left and the controls sit against the right edge, so the two
         never collide the way a centred title and a floated chip would. */
      /* The 132px right reservation is ONLY for the centred-title header (board.html,
         the one with an <h1>). It used to apply to every `body > header` — but the
         draftboard header is a WRAPPING flex row, and padding squeezes every wrapped
         line, not just the brand line. On a 412px phone that left 267px for the
         mode toggle, the on-the-clock ticker, the draft clock and the nav: all of
         them clipped at a hard edge two-thirds across the screen (reported from a
         live phone screenshot, 2026-08-19). Flex-row headers now keep slim padding;
         only the brand line needs to clear the pinned chip, handled below. */
      '  body > header{padding:10px 13px !important;text-align:left !important;}',
      '  body > header:has(> h1){padding-right:132px !important;}',
      /* mobilehdr.js compacts the collapsed draftboard header; the !important above
         would undo it, so restate the collapsed padding at equal weight. */
      '  body.mhdr-min header{padding:6px 12px !important;}',
      /* The draftboard Hide/Show toggle is margin-left:auto on the brand line — give
         it clearance so it cannot slide under the pinned identity chip. */
      '  #wpial-mhdr-toggle{margin-right:84px;}',
      '  body > header h1{font-size:19px !important;}',
      '  body > header > p{display:none !important;}',
      '  #snHdrSlot.sn-float{right:9px;}',
      /* On the draft board the header is a wrapping flex row that already carries the
         mode toggle, the clock and a scrolling control strip. Let the slot take its
         own line rather than squeezing in beside them and forcing a scroll. */
      /* The header is a wrapping flex row, so the slot lands on its own line under
         the nav. `margin-left:auto` alone does not push it to the right edge there —
         give it the full line and align its contents, or the chip floats stranded in
         the middle of an empty row looking like a layout accident. */
      /* `flex: 1 1 100%`, not `width:100%`. The base rule sets `flex:0 0 auto`, which
         pins flex-basis to the content size and clamps a `width:100%` to whatever the
         slot's contents happen to measure — it came out 497px in a 642px header and
         the chip stayed stranded mid-row. Growing the item is what actually claims
         the line; justify-content then puts the chip on its right edge. */
      /* The slot claims the right of line one; `.hdr-right`'s own auto margin has to
         stand down or the two fight over the same free space and the slot loses. */
      '  #snHdrSlot:not(.sn-float){margin-left:auto;flex:0 0 auto;}',
      '  header > .hdr-right{margin-left:0;}',
      /* Compact the brand so the chip fits beside it. mobilehdr.js already does exactly
         this, but only on the draft board — which is why the controls sat on line one
         there and wrapped to line two on the other four pages. Same rule, applied
         everywhere, so the header reads the same wherever you are. */
      '  header .logo b{font-size:15px;}',
      '  header .logo span{display:none;}',
      '}'
    ].join('');
    document.head.appendChild(css);
  }

  /* ---------------------------------------------------------------------
   * 3. The identity menu
   * ------------------------------------------------------------------ */
  var menuBuilt = false;
  /* Held across renders. renderMenu() rebuilds the panel with innerHTML, which
     would DESTROY the theme <select> we moved into it — and then
     getElementById('themeSel') returns null forever and the control is simply
     gone. Detach it before the rebuild, re-attach after. */
  var themeSel = null;

  /* The chip and the ☰ button need a host that is NOT the nav.

     On index.html the nav IS the tab bar, and on a phone the tab bar becomes the
     collapsed sheet — so parking the chip there hides your own account behind the
     menu you need the chip to open. It also made the chip a `nav button`
     neighbour, which is the selector index's tab switcher binds.

     Every page except index already has `.hdr-right`. index gets one created for
     it, floated to the right of its centred title. */
  /* NEVER put the chip inside `.hdr-right`. On a phone mobilehdr.js turns that into
     a horizontal scroller (`width:100%; flex-wrap:nowrap; overflow-x:auto`), and a
     `margin-left:auto` child inside a scroll container pushes the LEADING content
     out of the scrollable area entirely — LIVE/MOCK, Undo, Reset and Commish became
     unreachable, with "Commish" rendering as "mmish" clipped at the left edge. That
     was a real reported bug on the live draft board.

     So the chip and the nav control live in their own slot, a direct child of
     <header>. It cannot be scrolled away, which is also what the nav spec asked for:
     "the identity chip pins at the right edge and never scrolls away." */
  function menuHost() {
    var made = document.getElementById('snHdrSlot');
    if (made) return made;
    var header = document.querySelector('header');
    if (!header) return null;
    made = document.createElement('div');
    made.id = 'snHdrSlot';
    /* index.html's header is a centred title with no control row, so the slot floats
       against the right edge there. Every other page has a real header flex row and
       the slot is just the last item in it. */
    /* PINNED, not flowed — on every page except the draft board.
       Three attempts to place this with flex sizing all behaved differently across the
       six headers, because each one has a different mix of children and mobilehdr.js
       rewrites one of them on phones. Absolute positioning against the header does not
       care: top-right is top-right, whatever wraps below it — including on the draft
       board, whose header is a genuine multi-row control surface. The reserved
       padding-right below is what keeps its scrolling control strip from running under
       the pinned slot. */
    made.className = 'sn-float';
    header.appendChild(made);
    return made;
  }

  function buildIdentity() {
    if (menuBuilt) return;
    var host = menuHost();
    if (!host) return;

    var wrap = document.createElement('div');
    wrap.id = 'wpialId';

    var btn = document.createElement('button');
    btn.id = 'wpialIdBtn';
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', 'Your account and view options');

    var menu = document.createElement('div');
    menu.id = 'wpialIdMenu';
    menu.setAttribute('role', 'menu');

    wrap.appendChild(btn);
    wrap.appendChild(menu);
    host.appendChild(wrap);
    menuBuilt = true;

    btn.onclick = function (e) { e.stopPropagation(); toggleMenu(); };

    document.addEventListener('click', function (e) {
      if (!menu.classList.contains('open')) return;
      if (wrap.contains(e.target)) return;
      closeMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menu.classList.contains('open')) { closeMenu(); btn.focus(); }
    });

    renderIdentity();
    /* Render the panel once while it is still closed. Two reasons: the theme
       <select> is adopted out of the draft board's header immediately rather than
       only when someone first opens the menu, and the panel is display:none so
       the select stays in the document — getElementById still finds it, which
       matters because draftboard.html's own init does
       `$('#themeSel').value = ...` and would throw on a detached node.
       (It runs first anyway — inline script beats DOMContentLoaded — but relying
       on that ordering is how draft-night bugs get written.) */
    renderMenu();
  }

  function toggleMenu() {
    var m = document.getElementById('wpialIdMenu');
    if (!m) return;
    if (m.classList.contains('open')) closeMenu(); else openMenu();
  }
  function openMenu() {
    var m = document.getElementById('wpialIdMenu'), b = document.getElementById('wpialIdBtn');
    if (!m) return;
    renderMenu();
    m.classList.add('open');
    if (b) b.setAttribute('aria-expanded', 'true');
    var first = m.querySelector('a,button.mi');
    if (first) first.focus();
  }
  function closeMenu() {
    var m = document.getElementById('wpialIdMenu'), b = document.getElementById('wpialIdBtn');
    if (!m) return;
    m.classList.remove('open');
    if (b) b.setAttribute('aria-expanded', 'false');
  }

  function cbOn() {
    try { return !!(window.WPIAL_CB && window.WPIAL_CB.isOn()); } catch (e) { return false; }
  }

  function renderIdentity() {
    var btn = document.getElementById('wpialIdBtn');
    if (!btn) return;
    var name = teamName();
    var ini = initials();
    /* Pre-hydration this reads "Account" with a neutral glyph. Every render site
       for identity has to look correct with the name ABSENT — it arrives from a
       network round trip and the layout must not jump when it lands. */
    btn.innerHTML =
      '<span class="av">' + (ini ? esc(ini) : '👤') + '</span>' +
      '<span class="nm">' + esc(name || 'Account') + '</span>' +
      (cbOn() ? '<span class="cb" title="Colorblind mode is on">👓</span>' : '') +
      '<span class="ca">▾</span>';
  }

  function renderMenu() {
    var m = document.getElementById('wpialIdMenu');
    if (!m) return;
    var u = user();
    var name = teamName();
    var ini = initials();
    var sub = [];
    if (u && u.first) sub.push(esc(u.first));
    if (u && u.slot) sub.push('Slot ' + esc(u.slot));
    if (isCommish()) sub.push('Commissioner');

    var h = '';
    h += '<div class="hd">' +
           '<span class="av">' + (ini ? esc(ini) : '👤') + '</span>' +
           '<span><span class="t">' + esc(name || 'Not signed in') + '</span>' +
           (sub.length ? '<span class="s">' + sub.join(' · ') + '</span>' : '') +
           '</span></div>';

    /* No "My Depth Chart" row — Depth Chart is a nav item and roster.html already
       defaults to the signed-in owner, so a menu row was a second door to the same
       screen. One destination, one entrance. */
    h += '<a href="profile.html" role="menuitem">👤 My Profile</a>';

    h += '<div class="grp">View options</div>';
    h += '<button class="mi' + (cbOn() ? ' on' : '') + '" id="wpialCbRow" type="button" role="menuitemcheckbox"' +
         ' aria-checked="' + (cbOn() ? 'true' : 'false') + '">' +
           '👓 Colorblind mode' +
           '<span class="st">' + (cbOn() ? 'ON' : 'OFF') + '</span>' +
           '<span class="sw" aria-hidden="true"><i></i></span>' +
         '</button>';

    /* The draft board's theme picker moves in here from the header bar. It is a
       set-once preference sitting in the most crowded header on the site, and
       "view options" is where someone looks for it. The <select> is MOVED, not
       cloned, so the page's own onchange handler comes with it and there is no
       second control to keep in sync. */
    if (!themeSel) themeSel = document.getElementById('themeSel');
    if (themeSel && themeSel.parentNode) themeSel.parentNode.removeChild(themeSel);  // rescue before innerHTML
    if (themeSel) {
      h += '<div class="mi" style="cursor:default">🎨 Theme<span id="wpialThemeSlot" style="margin-left:auto"></span></div>';
    }

    if (isCommish()) {
      h += '<div class="grp">Commish</div>';
      h += '<a href="dashboard.html" role="menuitem">📊 Commish Dashboard</a>';
    }

    h += '<div class="sep"></div>';
    h += '<button class="mi danger" id="wpialLogout" type="button" role="menuitem">Log out</button>';

    m.innerHTML = h;

    var slot = document.getElementById('wpialThemeSlot');
    if (slot && themeSel) slot.appendChild(themeSel);   // move, never clone: one control, one handler

    var cbRow = document.getElementById('wpialCbRow');
    if (cbRow) cbRow.onclick = function (e) {
      /* stopPropagation is not optional here. renderMenu() replaces the panel's
         innerHTML, so by the time this click bubbles to the document listener the
         row is no longer a descendant of #wpialId — `wrap.contains(e.target)` is
         false and the "clicked outside, close the menu" branch fires on a click
         that was very much inside it. The menu would slam shut on every toggle. */
      if (e && e.stopPropagation) e.stopPropagation();
      try { if (window.WPIAL_CB) window.WPIAL_CB.set(!cbOn()); } catch (e2) {}
      renderMenu(); renderIdentity();
    };

    var out = document.getElementById('wpialLogout');
    if (out) out.onclick = function () {
      try { if (window.WPIAL_AUTH && window.WPIAL_AUTH.logout) return window.WPIAL_AUTH.logout(); } catch (e) {}
      location.reload();
    };
  }

  /* auth.js still builds its own chip and parks it in `nav || .hdr-right`. We do
     not stop it — that would mean editing the auth flow. We hide it, because the
     identity menu now says the same things and says them once. */
  function hideAuthChip() {
    var c = document.getElementById('wpial-chip');
    if (c) c.style.display = 'none';
  }

  /* ---------------------------------------------------------------------
   * 4. The shell — hash routing + the page-links its hardcoded nav lacks
   *
   * Named wireIndex() because the shell was index.html when it was written. The
   * shell is board.html since the 2026-08-16 root swap; the function is unchanged
   * because init() picks this branch by asking what the page HAS, not what it is
   * called. The name is kept so the call site and gotcha 33-B still match.
   * ------------------------------------------------------------------ */
  function wireIndex() {
    var navEl = document.querySelector('nav');
    var buttons = document.querySelectorAll('nav button[data-tab]');
    if (!buttons.length) return;

    function selectTab(tab, scroll) {
      if (validTabs().indexOf(tab) === -1) return false;
      var target = null;
      for (var i = 0; i < buttons.length; i++) {
        if (buttons[i].dataset.tab === tab) { target = buttons[i]; break; }
      }
      if (!target) return false;
      target.click();      // fire the page's own handler; never duplicate its logic
      if (scroll) {
        var top = function () { window.scrollTo(0, 0); };
        top(); requestAnimationFrame(top); setTimeout(top, 80);
      }
      return true;
    }

    var incoming = (location.hash || '').replace(/^#/, '');
    if (incoming) selectTab(incoming, true);

    for (var j = 0; j < buttons.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var t = btn.dataset.tab;
          /* The hash follows the VISIBLE tab, even one not in validTabs(). (The
             lesson came from the shell's old Gelly Feed 'board' tab, removed
             2026-08-20: bailing before the replaceState left the URL pointing at
             whatever tab the reader came from, so a refresh appeared to lose the
             click. selectTab() still refuses an unknown incoming hash, so writing
             an unlisted one costs nothing on the way back in.) */
          try { history.replaceState(null, '', '#' + t); } catch (e) {}
          /* Closes for EVERY tab. The old early return skipped this too, so on a
             phone tapping an unlisted tab in the sheet left the sheet open on top
             of the tab it had just switched to. */
          closeSheet();
        });
      })(buttons[j]);
    }

    window.addEventListener('hashchange', function () {
      selectTab((location.hash || '').replace(/^#/, ''), false);
    });

    /* The shell's <nav> is hardcoded, so a new NAV entry is invisible here unless we
       add it — which is exactly how the profile link went missing from the page
       most people open first. Add every entry that points at another page, then
       REORDER the whole bar to NAV order, so Draftboard and Depth Chart land in
       their specified positions instead of being appended at the end.

       THE TEST IS "does the hardcoded bar already have this?", NOT a filename.
       This read `item.page === 'index.html'` and skipped it, which was right only
       while index.html WAS the shell. After the root swap that one line meant the
       shell had no League News chip at all — the front page, unreachable from the
       page carrying every other tab. An entry with a `tab` is by definition already
       a button in this bar (that is what put us in this branch); everything else is
       a foreign page and needs injecting. The currentPage() test is belt-and-braces
       for a shell served under some other name. */
    function addExtraLinks() {
      if (!navEl) return;
      navItems().forEach(function (item) {
        if (item.tab || item.page === currentPage()) return;
        var id = 'sn-' + item.page.replace(/[^a-z0-9]/gi, '');
        if (document.getElementById(id)) return;
        var b = document.createElement('button');
        b.id = id;
        b.type = 'button';
        b.innerHTML = item.label;
        b.title = item.title || '';
        /* NO inline styling here. These three lines used to set an accent border,
           accent text and bold, to mark "this one leaves the page" — which is why
           League News, Draft Results and Depth Chart wore blue outlines on the shell
           and nowhere else. Inline styles beat every rule in injectStyles(), so the
           unified pill above cannot take effect until they are gone. The strip on
           every other page has never drawn that distinction, and the filled current
           tab already says where you are. */
        b.onclick = function () { window.location.href = item.page; };
        navEl.appendChild(b);
      });
      reorder();
    }

    function reorder() {
      if (!navEl) return;
      var wanted = [];
      navItems().forEach(function (item) {
        var el = item.tab
          ? navEl.querySelector('button[data-tab="' + item.tab + '"]')
          : document.getElementById('sn-' + item.page.replace(/[^a-z0-9]/gi, ''));
        if (el) wanted.push(el);
      });
      wanted.forEach(function (el) { navEl.appendChild(el); });   // appendChild moves
    }

    /* index owns the tab button and the section, so hiding them is this file's job
       too — NAV filtering alone would leave the hardcoded button sitting there. */
    function retireRosters() {
      if (!rostersRetired()) return;
      var btn = navEl && navEl.querySelector('button[data-tab="rosters"]');
      var sec = document.getElementById('rosters');
      if (btn) btn.hidden = true;
      if (sec) {
        /* If it is the active tab when it retires, hand the page to the first
           surviving tab rather than leaving the reader on a blank screen.
           This used to click the Gelly Feed ('board') button; that tab was
           removed 2026-08-20 (the feed lives on the paper), and Rosters is now
           the shell's DEFAULT tab — so after 2026-08-31 this fallback runs on
           EVERY hashless load of board.html, not just at the moment of expiry.
           It must always find a real, un-hidden button. */
        if (sec.classList.contains('active')) {
          var alive = navEl ? navEl.querySelectorAll('button[data-tab]') : [];
          for (var a = 0; a < alive.length; a++) {
            if (!alive[a].hidden && alive[a].dataset.tab !== 'rosters') {
              alive[a].click();
              break;
            }
          }
        }
        sec.hidden = true;
        sec.classList.remove('active');
      }
    }

    addExtraLinks();
    retireRosters();
    /* Both, on both events. retireRosters() used to run once at init, so a tab left open
       across the 6am Aug 31 boundary kept serving last season's round values from a
       section this constant exists to hide — while index.html's strip DID drop the chip,
       because renderStrip() re-runs on wpial-auth. The two pages disagreed about whether
       the tab existed. */
    function refresh() { addExtraLinks(); retireRosters(); }
    document.addEventListener('wpial-auth', refresh);
    document.addEventListener('wpial-profiles', refresh);
  }

  /* ---------------------------------------------------------------------
   * 5. Every other page — inject the strip
   * ------------------------------------------------------------------ */
  function renderStrip() {
    var header = document.querySelector('header');
    if (!header) return;

    var here = currentPage();
    var strip = document.getElementById('siteNav');
    if (!strip) {
      strip = document.createElement('div');       // a div, not a <nav> — gotcha 15
      strip.id = 'siteNav';
      strip.setAttribute('role', 'navigation');
      strip.setAttribute('aria-label', 'Site navigation');
      header.appendChild(strip);
    }

    var items = navItems();
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var isHere = (item.page === here);
      var href = isHere ? '#' : (item.page + (item.tab ? '#' + item.tab : ''));
      html += '<a href="' + href + '"' +
              (isHere ? ' class="here" aria-current="page"' : '') +
              (item.title ? ' title="' + esc(item.title) + '"' : '') +
              (isHere ? ' onclick="return false;"' : '') +
              '>' + item.label + '</a>';
    }
    strip.innerHTML = html;
  }

  /* ---------------------------------------------------------------------
   * 6. The phone nav — shown by default, hideable for draft day
   *
   * The control is a HIDE control, not a reveal. Its label says which way it
   * goes ("Hide menu" / "Show menu") rather than being a bare ☰, because a
   * hamburger next to an already-visible menu reads as decoration and a
   * hamburger next to a hidden one reads as "something is missing".
   *
   * The choice is remembered per device under `wpial-nav-collapsed`. That is the
   * whole point: an owner collapses it once on draft morning to get the board
   * back, and it stays collapsed for the rest of the draft without them
   * re-deciding on every page.
   * ------------------------------------------------------------------ */
  var NAV_COLLAPSE_KEY = 'wpial-nav-collapsed';

  function navCollapsed() {
    try { return localStorage.getItem(NAV_COLLAPSE_KEY) === '1'; } catch (e) { return false; }
  }

  function buildBurger() {
    if (document.getElementById('siteNavBurger')) return;
    /* The draft board already has a header-collapse control (mobilehdr.js's
       "▴ Hide"), and its collapsed rule ALREADY hides #siteNav along with everything
       else. Adding a second, differently-worded hide button next to it in the most
       crowded header on the site is the confusion, not the cure — so on that page we
       add nothing and let the existing control own it. */
    if (document.getElementById('wpial-mhdr-toggle') ||
        currentPage() === 'draftboard.html') return;
    var host = menuHost();
    if (!host) return;
    var b = document.createElement('button');
    b.id = 'siteNavBurger';
    b.type = 'button';
    b.setAttribute('aria-controls', 'siteNav');
    b.onclick = function (e) { e.stopPropagation(); toggleSheet(); };
    /* Before the identity chip, so the reading order is: brand · menu · you. */
    var id = document.getElementById('wpialId');
    if (id && id.parentNode === host) host.insertBefore(b, id); else host.appendChild(b);
    applyNavState(navCollapsed(), false);
  }

  function sheetEl() {
    return document.getElementById('siteNav') || document.querySelector('header nav') || document.querySelector('nav');
  }

  function applyNavState(collapsed, remember) {
    var s = sheetEl(), b = document.getElementById('siteNavBurger');
    if (s) s.classList.toggle('nav-collapsed', !!collapsed);
    if (b) {
      b.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      b.innerHTML = collapsed
        ? '<span aria-hidden="true">\u2630</span> Show menu'
        : '<span aria-hidden="true">\u2715</span> Hide menu';
      b.title = collapsed
        ? 'Show the navigation menu'
        : 'Hide the menu to give the board more room \u2014 stays hidden until you show it again';
    }
    if (remember) { try { localStorage.setItem(NAV_COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (e) {} }
  }

  function toggleSheet() {
    var s = sheetEl();
    if (!s) return;
    applyNavState(!s.classList.contains('nav-collapsed'), true);
  }

  /* Tapping a tab on index used to close the menu. It does not any more — the menu
     is the page's own tab bar there, and collapsing it on every tap would fight the
     preference the owner just set. */
  function closeSheet() { /* intentionally a no-op; see above */ }

  /* Another tab collapsed or expanded it — follow, without re-writing the key. */
  window.addEventListener('storage', function (e) {
    if (e && e.key === NAV_COLLAPSE_KEY) applyNavState(e.newValue === '1', false);
  });

  /* The slot is created before #siteNav on index (no strip there) but AFTER it on
     every page that gets one, because renderStrip() appends the strip first. That put
     the chip and the hide control on their own line *under* the nav on five of six
     pages, while index had them up beside the title — the same two controls in two
     different places depending on which page you were on.

     #siteNav is width:100% on a phone, so anything after it necessarily wraps below.
     Putting the slot before it is the whole fix: both then sit on the header's first
     line, next to the brand, everywhere. */
  function placeSlot() {
    var header = document.querySelector('header');
    var slot = document.getElementById('snHdrSlot');
    if (!header || !slot || slot.classList.contains('sn-float')) return;
    /* Immediately after the brand. Being merely "before the nav strip" was not enough:
       `.hdr-right` sits between them with `margin-left:auto`, which eats all the free
       space on line one and pushes anything after it onto line two. Sitting directly
       after `.logo` is the only position that does not depend on how much free space
       some other element decides to claim. */
    var logo = header.querySelector('.logo');
    var after = logo ? logo.nextSibling : header.firstChild;
    if (slot.previousSibling !== logo) header.insertBefore(slot, after);
  }

  /* ---------------------------------------------------------------------
   * 7. --hdr-h, published from a MEASUREMENT (gotcha 33-A)
   * ------------------------------------------------------------------ */
  function trackHeaderHeight() {
    var header = document.querySelector('header');
    if (!header) return;
    var apply = function () {
      var h = Math.round(header.getBoundingClientRect().height);
      if (h > 0) document.documentElement.style.setProperty('--hdr-h', h + 'px');
    };
    apply();
    if (window.ResizeObserver) { try { new ResizeObserver(apply).observe(header); } catch (e) {} }
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(apply).catch(function () {});
    document.addEventListener('wpial-auth', function () { setTimeout(apply, 50); });
  }

  /* ---------------------------------------------------------------------
   * 8. Init
   * ------------------------------------------------------------------ */
  function init() {
    injectStyles();

    /* WHICH BRANCH IS DECIDED BY WHAT THE PAGE HAS, NOT BY WHAT IT IS CALLED.
       This read `currentPage() === 'index.html'`, and currentPage() returns
       'index.html' for every page it does not recognise — press.html included. So the
       paper took the shell branch: renderStrip() never ran and THE PAPER SHIPPED WITH
       NO SITE NAV AT ALL. The only way off it was the identity menu.

       It also explains the dead "Hide menu" button. buildBurger() runs on every page,
       so the control existed; sheetEl() looks for #siteNav, which was never created,
       and fell through to `querySelector('nav')` — on the paper that is the page
       INDEX, `nav.pager`. Tapping the button toggled .nav-collapsed onto the pager,
       which nothing styles, so nothing happened.

       Asking what the page HAS also survives the filenames changing, which they are
       about to: the shell is whichever page carries the hardcoded tab bar. */
    var shellTabs = document.querySelector('nav button[data-tab]');
    if (shellTabs) {
      wireIndex();
      /* the shell's nav IS the sheet on a phone — it is the page's own tab bar. */
      var n = document.querySelector('header nav') || document.querySelector('nav');
      if (n && !document.getElementById('siteNav')) n.id = n.id || 'siteNav';
    } else {
      renderStrip();
      document.addEventListener('wpial-auth', function () { renderStrip(); placeSlot(); });
    }

    buildIdentity();
    buildBurger();
    hideAuthChip();
    placeSlot();

    /* Identity arrives from a network round trip; so does the commish flag, which
       decides whether the menu has a Commish section at all. */
    document.addEventListener('wpial-auth', function () {
      hideAuthChip(); renderIdentity();
      /* Guarded like every other lookup in this file. buildIdentity() bails when
         querySelector('header') finds nothing, and then #wpialIdMenu does not exist —
         so on any page without a <header> this line threw inside a wpial-auth listener.
         Every page in the repo today HAS a header, so this is defensive rather than a
         live fix; it is here because the identical unguarded shape took the paper down
         on 2026-08-16 and the auth path fires on every page on draft night. */
      var idMenu = document.getElementById('wpialIdMenu');
      if (idMenu && idMenu.classList.contains('open')) renderMenu();
    });
    document.addEventListener('wpial-profiles', renderIdentity);

    trackHeaderHeight();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* Exposed so cbmode.js can keep the chip's 👓 marker honest when the mode is
     changed from somewhere else — another tab, or the gate toggle. */
  window.WPIAL_NAV = { refresh: function () { renderIdentity(); }, closeMenu: closeMenu };
})();
