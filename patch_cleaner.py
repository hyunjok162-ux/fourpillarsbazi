import sys
p='index.html'
s=open(p,encoding='utf-8').read()

BLOCK = r'''
<script id="fp-read-clean">
/* ==========================================================================
   READING TEXT CLEAN-UP
   The readings are written in English, but several templates still printed the
   chart's own Chinese characters inside the prose (core element 壬, 戌 Dog,
   Spouse seat on 戌), the old percentage scores, and sentences that began in
   lowercase after a period. This pass rewrites those strings in the reading
   surfaces only: the chart tables keep their hanja, because there the glyph is
   the chart itself.
   ========================================================================== */
(function () {
  "use strict";
  var SCOPES = [
    "#dashboard-box", "#free-tool-exposed", "#free-tool-pastlife", "#free-tool-compat",
    "#free-tool-celeb", "#free-tool-love199", "#free-tool-wealth199",
    "#report-modal", "#fp27-modal", "#report-2027-modal", "#fpc-dossier", ".fpv-report"
  ].join(",");
  var SKIP = ".pillar-table,.hanja-sub,.fpv-your-pillar,canvas,svg,script,style,textarea,input,select,[data-keep-hanja]";

  var TERMS = {
    "正官格": "Duty structure", "七殺格": "Pressure structure", "正財格": "Earned Money structure",
    "偏財格": "Side Money structure", "食神格": "Easy Talent structure", "傷官格": "Sharp Tongue structure",
    "偏印格": "Odd Talent structure", "正印格": "Support structure", "建祿格": "Established Lu structure",
    "陽刃格": "Yang Blade structure", "正官": "Duty", "七殺": "Pressure", "七杀": "Pressure",
    "正財": "Earned Money", "正财": "Earned Money", "偏財": "Side Money", "偏财": "Side Money",
    "食神": "Easy Talent", "傷官": "Sharp Tongue", "伤官": "Sharp Tongue", "偏印": "Odd Talent",
    "正印": "Support", "比肩": "Twin", "劫財": "Rival", "劫财": "Rival", "建祿": "Established Lu",
    "陽刃": "Yang Blade", "華蓋": "Canopy Star", "天乙貴人": "Noble Star", "貴人": "Noble Star",
    "六合": "union", "三合": "trine", "沖": "clash", "刑": "punishment", "破": "destruction",
    "害": "harm", "合": "union", "用神": "reset element", "喜神": "supporting element",
    "格局": "structure", "調候": "climate", "身強": "strong", "身弱": "weak", "五行": "five elements",
    "陰": "Yin", "陽": "Yang", "煞": "pressure", "祿": "lu", "命": "life", "運": "luck", "柱": "pillar",
    "金": "Metal", "木": "Wood", "水": "Water", "火": "Fire", "土": "Earth"
  };
  var STEM = {
    "甲": "Yang Wood", "乙": "Yin Wood", "丙": "Yang Fire", "丁": "Yin Fire", "戊": "Yang Earth",
    "己": "Yin Earth", "庚": "Yang Metal", "辛": "Yin Metal", "壬": "Yang Water", "癸": "Yin Water"
  };
  var BRANCH = {
    "子": "Rat", "丑": "Ox", "寅": "Tiger", "卯": "Rabbit", "辰": "Dragon", "巳": "Snake",
    "午": "Horse", "未": "Goat", "申": "Monkey", "酉": "Rooster", "戌": "Dog", "亥": "Pig"
  };
  var HANJA = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

  function qual(n) {
    n = Number(n) || 0;
    if (n <= 0) return "absent";
    if (n < 7) return "scarce";
    if (n < 14) return "present";
    if (n < 22) return "moderate";
    if (n < 30) return "strong";
    return "dominant";
  }

  function clean(v) {
    if (!v) return v;
    var out = v;
    /* 1. the old percentage scores, in the shapes the templates print them */
    out = out.replace(/(\d{1,3}(?:\.\d+)?)\s*%\s*of your chart/gi, function (m, n) { return "a " + qual(n) + " share of your chart"; });
    out = out.replace(/(\d{1,3}(?:\.\d+)?)\s*%\s*support/gi, function (m, n) { return qual(n) + " support"; });
    out = out.replace(/\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)/g, function (m, n) { return "(" + qual(n) + ")"; });
    out = out.replace(/\bat\s+(\d{1,3}(?:\.\d+)?)\s*%/gi, function (m, n) { return "at a " + qual(n) + " level"; });
    out = out.replace(/(\d{1,3}(?:\.\d+)?)\s*%/g, function (m, n) { return qual(n); });
    out = out.replace(/\b(\d{1,3})\s*\/\s*100\b/g, function (m, n) {
      n = Number(n) || 0;
      return n >= 78 ? "very high" : n >= 62 ? "high" : n >= 46 ? "medium" : n >= 30 ? "low" : "very low";
    });
    out = out.replace(/\(\s*\d+(?:\.\d+)?\s*pts?\s*\)/gi, "");
    /* 2. the chart's own characters, in prose only */
    if (HANJA.test(out)) {
      var keys = Object.keys(TERMS).sort(function (a, b) { return b.length - a.length; });
      for (var k = 0; k < keys.length; k++) {
        if (out.indexOf(keys[k]) >= 0) out = out.split(keys[k]).join(TERMS[keys[k]]);
      }
      out = out.replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g, function (ch) {
        return STEM[ch] || BRANCH[ch] || "";
      });
      /* "Yang Water 壬" becomes "Yang Water Yang Water" */
      out = out.replace(/\b(Yang|Yin) (Wood|Fire|Earth|Metal|Water)\s+\1 \2\b/g, "$1 $2");
      out = out.replace(/\b(Rat|Ox|Tiger|Rabbit|Dragon|Snake|Horse|Goat|Monkey|Rooster|Dog|Pig)\s+\1\b/g, "$1");
    }
    /* 3. spacing left by a removed glyph */
    out = out.replace(/\(\s*\)/g, "").replace(/\[\s*\]/g, "");
    out = out.replace(/\s+([,.;:!?])/g, "$1").replace(/[ \t]{2,}/g, " ");
    out = out.replace(/\s+·\s+/g, " · ");
    /* 4. "a Odd Talent" -> "an Odd Talent" */
    out = out.replace(/\ba ([AEIOU][A-Za-z])/g, "an $1").replace(/\bA ([AEIOU][A-Za-z])/g, "An $1");
    /* 5. a sentence that began in lowercase after a full stop */
    out = out.replace(/(^|[.!?]\s+)([a-z])/g, function (m, p, c) { return p + c.toUpperCase(); });
    return out;
  }

  function cleanElement(root) {
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var hits = [];
    while (walker.nextNode()) hits.push(walker.currentNode);
    for (var i = 0; i < hits.length; i++) {
      var t = hits[i], el = t.parentElement;
      if (!el) continue;
      if (el.closest && el.closest(SKIP)) continue;
      if (/^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(el.nodeName)) continue;
      var v = t.nodeValue;
      if (!v || !(/[%\u3400-\u9fff]/.test(v) || /\ba [AEIOU]/.test(v) || /(^|[.!?]\s+)[a-z]/.test(v))) continue;
      var nv = clean(v);
      if (nv !== v) t.nodeValue = nv;
    }
  }

  function sweep() {
    var rs = document.querySelectorAll(SCOPES);
    for (var i = 0; i < rs.length; i++) {
      if (rs[i].style && rs[i].style.display === "none" && !rs[i].textContent) continue;
      cleanElement(rs[i]);
    }
  }
  window.fpCleanReadingText = sweep;

  var pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(function () { pending = false; try { sweep(); } catch (e) {} }, 140);
  }
  try {
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var n = muts[i].target;
        var el = n.nodeType === 1 ? n : n.parentElement;
        if (el && el.closest && el.closest(SCOPES)) { schedule(); return; }
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  } catch (e) {}
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", schedule);
  else schedule();
  window.addEventListener("load", schedule);
  setTimeout(schedule, 1200);
  setTimeout(schedule, 3200);
})();
</script>
'''
i = s.rfind('</body>')
assert i > 0
s = s[:i] + BLOCK + s[i:]
open(p,'w',encoding='utf-8').write(s)
print('inserted sanitizer, len', len(s))
