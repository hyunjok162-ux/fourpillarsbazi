import re, sys, io
p='index.html'
s=open(p,encoding='utf-8').read()
orig=s
def rep(old,new,count=1,label=''):
    global s
    n=s.count(old)
    if n<1:
        print('MISS:',label or old[:70]); sys.exit(1)
    if count==1 and n>1:
        print('AMBIG(%d):'%n,label or old[:70])
    s=s.replace(old,new,count if count else n)
    print('ok:',label or old[:60], '(%d)'%n)

# ---------------------------------------------------------------- 1. CSS
CSS = r'''
<style id="fp-mobile-qa">
/* ===== 420px phone fixes (mobile layout QA) ============================== */
html { scroll-padding-top: 70px; }
/* the fixed reading bar is 51px tall; the page used 48px of top padding, so
   the first line of every card (STEP 1, Saved on this device) slid under it */
body.fp-view { padding-top: 64px !important; }
/* the fixed purchase bar must never sit on the last row of a reading */
body.fp-view:not(.fp-gate-on) { padding-bottom: 122px; }
.fp-tool-back { min-height: 51px; box-sizing: border-box; }
/* INFO badge on the wide menu card: keep it off the subtitle line */
.fp-hm-card.wide .fp-hm-line { padding-right: 50px; }
.fp-hm-card.wide .fp-hm-tag { top: 9px; right: 9px; }
/* a tab row that runs past the edge fades, and keeps a little air at the end */
#fp-catbar .fp-cat-scroll {
  padding-right: 26px;
  -webkit-mask-image: linear-gradient(to right, #000 90%, transparent 100%);
  mask-image: linear-gradient(to right, #000 90%, transparent 100%);
}
@media (max-width: 480px) {
  /* the quick-question chips wrap instead of being cut off mid-word */
  .fp-dock-chips {
    flex-wrap: wrap; overflow-x: visible; padding-bottom: 3px;
    -webkit-mask-image: none; mask-image: none;
  }
  .fp-dock-chips button { font-size: 10px; padding: 6px 9px; }
  /* the featured rail shows a clean sliver of the next card, not half a badge */
  .fp-rail { position: relative; }
  .fp-rail-card { flex: 0 0 86%; }
  .fp-rail::after {
    content: ""; position: absolute; right: 0; top: 0; bottom: 10px; width: 30px;
    pointer-events: none; border-radius: 0 16px 16px 0;
    background: linear-gradient(90deg, rgba(8, 11, 22, 0), rgba(8, 11, 22, 0.96));
  }
  /* the ten-year cycle strip keeps its last card clear of the edge */
  .fp-luck-strip, .dc-strip { padding-right: 24px; }
}
</style>
'''
s = s.replace('</head>', CSS + '</head>', 1)
print('ok: css block')

# ---------------------------------------------------------------- 2. emoji / glyphs
s = s.replace('✦', '·')
s = s.replace('➔', '→')
s = s.replace('𝕏 Post', 'X Post')
s = s.replace('📘 FB', 'FB')
# cat-archetype glyphs that have no glyph in many Android fonts (▯ on phones)
for a,b in [('❀','🌸'),('❅','❄️'),('❧','🌿'),('☾','🌙'),('⚔','⚔️'),
            ('◍','🌗'),('◇','💎'),('☀','☀️'),('☂','🌧️'),('☔','🌊')]:
    s = s.replace(a,b)
s = s.replace('ctx.fillText("⚑  "', 'ctx.fillText("·  "')
s = s.replace('content: "▸"', 'content: "›"')
s = s.replace('>↺ \'', '>← \'')
s = s.replace('(°, east + / west −)', '(°, east + / west -)')
s = s.replace(' ·odd talent', ' · Odd Talent').replace('·odd talent','· Odd Talent')
s = s.replace(' ·duty<', ' · Duty<').replace('·duty<','· Duty<')
s = s.replace(' ·rival<', ' · Rival<').replace('·rival<','· Rival<')
print('ok: glyphs')

# ---------------------------------------------------------------- 3. scroll offset + instant open
rep('''  function scrollToView(node) {
    if (!node) return;
    var top = node.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop || 0) - 54;
    scrollToY(top);
  }''','''  function scrollToView(node, instant) {
    if (!node) return;
    var barEl = document.querySelector(".fp-tool-back");
    var off = (barEl && barEl.offsetHeight ? barEl.offsetHeight : 54) + 12;
    var top = node.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop || 0) - off;
    if (instant) {
      top = Math.max(0, top);
      try { window.scrollTo(0, top); } catch (e) { window.scrollTo(0, top); }
      return;
    }
    scrollToY(top);
  }''', label='scrollToView offset')

rep('''    /* the form is the screen, so the menu lands on it, not on whatever part of
       the card was asked for; that part opens after the button (pendingFocus) */
    var gate = el("input-box");
    if (gate && body().classList.contains("fp-gate-on")) scrollToView(gate);
    else scrollToView(target);
    return true;''','''    /* Every reading opens at the very top of its own screen. The old smooth
       scroll was still running when the visitor tapped Show my reading, and the
       first tap only stopped the scroll — so this jump is instant, and the form
       (or the card) always starts below the fixed bar. */
    try { window.scrollTo(0, 0); } catch (e) { window.scrollTo(0, 0); }
    if (pendingFocus && !body().classList.contains("fp-gate-on")) {
      var wantEl = document.querySelector(pendingFocus);
      pendingFocus = null;
      if (wantEl) setTimeout(function () { scrollToView(wantEl, true); }, 60);
    }
    return true;''', label='instant open')

rep('''    var target = menu ? el(menu.card) : null;
    if (target) scrollToView(target);
    if (want) setTimeout(function () { scrollToView(want); }, 120);''','''    var target = menu ? el(menu.card) : null;
    if (target) scrollToView(target, true);
    if (want) setTimeout(function () { scrollToView(want, true); }, 120);''', label='afterReveal instant')

# ---------------------------------------------------------------- 4. per-tool loading line
rep('''"OPENING YOUR IN-DEPTH 6-CHAPTER READING..."
      ];''','''(window.FP_SCAN_FINAL || "OPENING YOUR IN-DEPTH 6-CHAPTER READING...")
      ];''', label='scan final line')

rep('''  function wrapReveal() {
    if (typeof window.triggerScan !== "function" || window.triggerScan.__fpGate) return;
    var run = window.triggerScan;
    var wrapped = function () {
      var ready = fieldValue("byear") && fieldValue("bmonth") && fieldValue("bday");
      var out = run.apply(this, arguments);''','''  function wrapReveal() {
    if (typeof window.triggerScan !== "function" || window.triggerScan.__fpGate) return;
    var run = window.triggerScan;
    /* each free tool says what it is doing, not the paid 6-chapter line */
    var SCAN = {
      exposed:  "READING YOUR CHART...",
      pastlife: "SEARCHING YOUR PAST LIVES...",
      compat:   "ANALYZING COMPATIBILITY...",
      celeb:    "MATCHING YOUR CHART TO THE STARS...",
      love:     "READING YOUR LOVE FLAGS...",
      wealth:   "TRACING YOUR WEALTH DNA...",
      chart:    "CALCULATING YOUR FOUR PILLARS...",
      health:   "READING YOUR BODY BALANCE..."
    };
    var wrapped = function () {
      try {
        window.FP_SCAN_FINAL = (current && SCAN[current]) || "OPENING YOUR IN-DEPTH 6-CHAPTER READING...";
      } catch (e) {}
      var ready = fieldValue("byear") && fieldValue("bmonth") && fieldValue("bday");
      var out = run.apply(this, arguments);''', label='scan phrase map')

# ---------------------------------------------------------------- 5. expose hook: no hanja, no %
rep('''        dx1 = "Day master " + c.dm + " is supported by " + sup + "% of your chart while " + dom[0] +
              " carries " + dom[1] + "% \\u2014 a chart shaped like this hides what it needs instead of asking twice.";''','''        var qSup = (typeof fpQual === "function" ? fpQual(sup) : "Moderate").toLowerCase();
        var qDom = (typeof fpQual === "function" ? fpQual(dom[1]) : "Moderate").toLowerCase();
        dx1 = "Your day master is " + stemEn(c.dm) + ", and " + qSup + " support from the rest of the chart is what keeps it standing. " +
              dom[0] + " is the loudest element here (" + qDom + ") \\u2014 a chart shaped like this hides what it needs instead of asking twice.";''', label='expose hook')

rep('''  function branchLine() {
    var h = firstHit(); if (!h) return "";
    var a = zhiAt(h.a), b = zhiAt(h.b);
    if (!a || !b) return "";''','''  function stemEn(z) {
    return ({ "甲": "Yang Wood", "乙": "Yin Wood", "丙": "Yang Fire", "丁": "Yin Fire", "戊": "Yang Earth",
              "己": "Yin Earth", "庚": "Yang Metal", "辛": "Yin Metal", "壬": "Yang Water", "癸": "Yin Water" })[z] || z;
  }
  function branchEn(z) {
    return ({ "子": "Rat", "丑": "Ox", "寅": "Tiger", "卯": "Rabbit", "辰": "Dragon", "巳": "Snake",
              "午": "Horse", "未": "Goat", "申": "Monkey", "酉": "Rooster", "戌": "Dog", "亥": "Pig" })[z] || z;
  }

  function branchLine() {
    var h = firstHit(); if (!h) return "";
    var a = zhiAt(h.a), b = zhiAt(h.b);
    if (!a || !b) return "";''', label='branch helpers')

rep('''    return a + b + " " + (REL_EN[h.type] || "friction") + " " + where + ".";''','''    return branchEn(a) + "\\u2013" + branchEn(b) + " " + (REL_EN[h.type] || "friction") + " " + where + ".";''', label='branchLine english')

# ---------------------------------------------------------------- 6. What's Inside: english stem
rep('''setV("dyn-card-1-desc", "core element <strong>" + dm + "</strong> " + ((DM_PROFILES[dm] && DM_PROFILES[dm].name) || "") + " · " + g.en + " · " + dom[0] + " dominant in your chart" + (stars.length ? " · " + stars.join(" · ") : "") + ".");''','''setV("dyn-card-1-desc", "core element <strong>" + fpStemEn(dm) + "</strong> · " + ((DM_PROFILES[dm] && DM_PROFILES[dm].name) || "") + " · " + g.en + " · " + dom[0] + " dominant in your chart" + (stars.length ? " · " + stars.join(" · ") : "") + ".");''', label='dyn card 1 desc')

rep('''setV("dyn-card-1-sub", g.en + " & core element " + dm);''','''setV("dyn-card-1-sub", g.en + " & core element " + fpStemEn(dm));''', label='dyn card 1 sub')

rep('''then the 2026–2031 annual timeline scored against core element " + dm + "."''','''then the 2026–2031 annual timeline scored against core element " + fpStemEn(dm) + "."''', label='dyn card 2')

# a small helper next to the card renderer
rep('''  const C = window.ACTIVE_CHART_RESULT;
  if (!C) return;
  const P = C.pillars, dm = C.dm, g = C.gyeokInfo, pcts = C.elemPcts || {};''','''  const C = window.ACTIVE_CHART_RESULT;
  if (!C) return;
  const P = C.pillars, dm = C.dm, g = C.gyeokInfo, pcts = C.elemPcts || {};
  const fpStemEn = function (z) {
    return ({ "甲": "Yang Wood", "乙": "Yin Wood", "丙": "Yang Fire", "丁": "Yin Fire", "戊": "Yang Earth",
              "己": "Yin Earth", "庚": "Yang Metal", "辛": "Yin Metal", "壬": "Yang Water", "癸": "Yin Water" })[z] || z;
  };''', label='fpStemEn helper')

open(p,'w',encoding='utf-8').write(s)
print('written', len(orig), '->', len(s))
