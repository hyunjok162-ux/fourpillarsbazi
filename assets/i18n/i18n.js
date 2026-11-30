/* ==========================================================================
   The Four Pillars — multilingual layer
   --------------------------------------------------------------------------
   Eight languages: English (default), 한국어, 中文, Español, 日本語, Français,
   Deutsch, हिन्दी. Nothing is sent anywhere: the dictionary and the sentence
   templates for a language are static JSON files next to this one, fetched
   once and kept in memory.

   Language is chosen in this order
       1. ?lang=ko (also en/zh/es/ja/fr/de/hi)  — a shared link wins
       2. localStorage('fp_lang')               — what this visitor chose last
       3. navigator.languages                    — where the browser is from
       4. English

   How the page is translated
       · every text node is looked up by its exact, whitespace-normalised
         English string in the language dictionary
       · the readings are built by concatenating literal text with computed
         values ("You are " + trait + "; your " + person + " is " + …), so a
         plain dictionary can never hold them. Those sentences are matched
         against templates — the literal skeleton with {0}, {1} slots — and
         the values that fill the slots are translated too. This is what keeps
         Korean/Japanese word order right instead of translating fragments.
       · placeholder / title / aria-label / alt are looked up the same way
       · a MutationObserver re-runs the pass whenever the site renders new
         markup (chart result, tool cards, modals, calendar)
       · numbers, hanja, emoji and anything without an entry are left exactly
         as they are, so no existing logic is touched

   The switcher is injected into the page header and carries
   data-fp-i18n-skip so it never translates itself.
   ========================================================================== */
(function () {
  "use strict";

  var V = "20261201h";
  var LANGS = [
    { code: "en", label: "EN", name: "English", html: "en" },
    { code: "ko", label: "한국어", name: "한국어", html: "ko" },
    { code: "zh", label: "中文", name: "简体中文", html: "zh-CN" },
    { code: "es", label: "ES", name: "Español", html: "es" },
    { code: "ja", label: "日本語", name: "日本語", html: "ja" },
    { code: "fr", label: "FR", name: "Français", html: "fr" },
    { code: "de", label: "DE", name: "Deutsch", html: "de" },
    { code: "hi", label: "हिन्दी", name: "हिन्दी", html: "hi" }
  ];
  var CODES = LANGS.map(function (l) { return l.code; });
  var STORE_KEY = "fp_lang";
  var BASE = "assets/i18n/";
  var ATTRS = ["placeholder", "title", "aria-label", "alt"];
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, CANVAS: 1, CODE: 1, PRE: 1 };

  var current = "en";
  var dicts = {};            // code -> dictionary
  var tpls = {};             // code -> template index
  var loading = {};          // code -> Promise
  var originals = new Map(); // text node -> original string
  var touched = new WeakSet();
  var lastWritten = new WeakMap(); // text node -> the string we put there
  var applying = false;
  var pending = false;
  var observer = null;
  var api = { errors: [] };
  var maskedIndex = Object.create(null);   // "text with # for numbers" -> [source strings]

  function isCode(c) { return CODES.indexOf(c) !== -1; }
  function norm(s) { return String(s).replace(/\s+/g, " ").trim(); }
  function hasLetters(s) { return /[A-Za-z]/.test(s); }

  /* ---------------------------------------------------------------- detection */
  function detect() {
    try {
      var q = new URLSearchParams(location.search).get("lang");
      if (q) {
        q = q.toLowerCase().replace("_", "-").slice(0, 2);
        if (isCode(q)) return q;
      }
    } catch (e) { /* no URL API */ }
    try {
      var saved = localStorage.getItem(STORE_KEY);
      if (saved && isCode(saved)) return saved;
    } catch (e) { /* private mode */ }
    var list = navigator.languages || [navigator.language || "en"];
    for (var i = 0; i < list.length; i++) {
      var l = String(list[i] || "").toLowerCase();
      if (l === "en" || l.indexOf("en-") === 0) return "en";   // en-IN stays English
      if (l.indexOf("ko") === 0) return "ko";
      if (l.indexOf("zh") === 0) return "zh";
      if (l.indexOf("es") === 0) return "es";
      if (l.indexOf("ja") === 0) return "ja";
      if (l.indexOf("fr") === 0) return "fr";
      if (l.indexOf("de") === 0) return "de";
      if (l.indexOf("hi") === 0) return "hi";
    }
    return "en";
  }

  /* ------------------------------------------------------------- dictionary */
  function isEmailOrUrl(s) {
    return /^[^\s@]+@[^\s@]+$/.test(s) || /^(https?:\/\/|www\.)/i.test(s);
  }

  function buildMaskedIndex(d) {
    var idx = Object.create(null);
    for (var k in d) {
      if (!/\d/.test(k)) continue;
      var mk = k.replace(/\d+(?:[.,]\d+)?/g, "#");
      if (mk === k) continue;
      (idx[mk] || (idx[mk] = [])).push(k);
    }
    return idx;
  }

  function loadDict(code) {
    if (dicts[code]) return Promise.resolve(dicts[code]);
    if (loading[code]) return loading[code];
    loading[code] = fetch(BASE + code + ".json?v=" + V, { cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("dictionary " + code + ": HTTP " + r.status);
        return r.json();
      })
      .then(function (d) {
        dicts[code] = d;
        if (code === current) maskedIndex = buildMaskedIndex(d);
        return d;
      })
      .catch(function (err) { api.errors.push(String(err)); return null; });
    return loading[code];
  }

  /* -------------------------------------------------------------- templates */
  /* A template is [lit0, lit1, …, litN, translation]; the translation holds
     {0}…{N-1}. Matching walks the literal skeleton with lazy wildcards, so the
     value that fills a slot can be wrapped in the target language's own word
     order. */
  var TPL_PREFIX = 6;

  function tplIndex(list) {
    var idx = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var lit0 = String(e[0] || "");
      var lit = "";
      for (var j = 0; j < e.length - 1; j++) lit += e[j];
      if (lit.length < 8) continue;
      var key = lit0.slice(0, Math.min(TPL_PREFIX, lit0.length)).toLowerCase() || "*";
      (idx[key] || (idx[key] = [])).push({ e: e, litLen: lit.length, re: null });
    }
    for (var k in idx) idx[k].sort(function (a, b) { return b.litLen - a.litLen; });
    return idx;
  }

  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  function collapse(s) { return String(s).replace(/\s+/g, " "); }

  function entryRegex(entry) {
    if (entry.re) return entry.re;
    var parts = entry.e.slice(0, -1).map(collapse);
    var last = parts.length - 1;
    /* the text is matched with its own edges trimmed, so trim the edges of the
       skeleton too — inner spacing stays exact */
    parts[0] = parts[0].replace(/^\s+/, "");
    parts[last] = parts[last].replace(/\s+$/, "");
    var src = "^";
    for (var i = 0; i < parts.length; i++) {
      src += esc(parts[i]);
      if (i < parts.length - 1) src += "(.{1,300}?)";
    }
    src += "$";
    entry.re = new RegExp(src, "i");
    return entry.re;
  }

  function candidates(text) {
    var idx = tpls[current];
    if (!idx) return null;
    var t = text.toLowerCase();
    for (var n = TPL_PREFIX; n >= 1; n--) {
      var hit = idx[t.slice(0, n)];
      if (hit) return hit;
    }
    return idx["*"] || null;      // templates that open with a value
  }

  /* ---- value translation: the slotted words are usually dictionary entries */
  function translateSlot(v, depth) {
    var d = dicts[current];
    if (!d) return v;
    var s = norm(v);
    if (!s) return v;
    var lead = /^\s*/.exec(v)[0];
    var trail = /\s*$/.exec(v)[0];
    if (!hasLetters(s)) return v;                 // numbers, hanja, emoji, dashes
    var hit = d[s];
    if (typeof hit === "string" && hit) return lead + hit + trail;
    /* a value that opens a sentence is capitalised; the dictionary is not */
    var lower = s.charAt(0).toLowerCase() + s.slice(1);
    if (lower !== s && typeof d[lower] === "string") return lead + d[lower] + trail;
    if (/^\d/.test(s)) return v;
    /* a value that is itself a built sentence ("a vine that finds the light
       through a wall, and…” ) gets one more pass through the templates */
    if (depth < 2 && s.split(" ").length >= 3) {
      var again = applyTemplateAt(s, depth + 1);
      if (again !== null) return lead + again + trail;
    }
    return v;
  }

  function applyTemplate(raw) { return applyTemplateAt(raw, 0); }

  function applyTemplateAt(raw, depth) {
    var t = norm(raw);
    if (t.length < 10 || !hasLetters(t)) return null;
    var list = candidates(t);
    if (!list) return null;
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      var re = entryRegex(entry);
      var m = re.exec(t);
      if (!m) continue;
      var ok = true;
      if (!String(entry.e[0]).trim() && m[1] && m[1].length > 60) continue;
      for (var g = 1; g < m.length; g++) {
        var v = m[g];
        if (!v || v.length > 260) { ok = false; break; }
        if (!hasLetters(v) && !/\d/.test(v)) { ok = false; break; }
      }
      if (!ok) continue;
      var tr = entry.e[entry.e.length - 1];
      var out = tr;
      for (var s = 1; s < m.length; s++) {
        out = out.split("{" + (s - 1) + "}").join(translateSlot(m[s], depth));
      }
      if (out.indexOf("{") !== -1 && /\{\d+\}/.test(out)) continue;
      out = tidy(out);
      if (!out || badOutput(out)) continue;
      var lead = /^\s*/.exec(raw)[0];
      var trail = /\s*$/.exec(raw)[0];
      return lead + out + trail;
    }
    return null;
  }

  function tidy(s) {
    s = s.replace(/\s{2,}/g, " ").replace(/\s+([,.;:!?%)\]])/g, "$1").replace(/([(\[])\s+/g, "$1");
    if (current === "ko") {
      s = s.replace(/있은/g, "있는").replace(/없은/g, "없는").replace(/\s+때문에\s+/g, " 때문에 ");
      s = koreanParticles(s);
    }
    return s.trim() ? s : "";
  }

  /* A match is only kept when the result reads as the target language: no long
     run of untouched English words, and some of the target script present. */
  var LATIN_RUN = /[A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){4,}/;
  var SCRIPT = { ko: /[\uac00-\ud7a3]/, ja: /[\u3040-\u30ff\u4e00-\u9fff]/, zh: /[\u4e00-\u9fff]/, hi: /[\u0900-\u097f]/ };

  function badOutput(s) {
    if (!s) return true;
    var sc = SCRIPT[current];
    if (!sc) return false;                       // es/fr/de share the Latin script
    if (LATIN_RUN.test(s)) return true;
    return !sc.test(s);
  }

  /* ---- Korean particles: the slot value decides 은/는, 이/가, 을/를, 과/와 */
  function hasJong(ch) {
    var c = ch.charCodeAt(0);
    if (c >= 0xAC00 && c <= 0xD7A3) return (c - 0xAC00) % 28 !== 0;
    if (c >= 0x3131 && c <= 0x318E) return [1, 4, 7, 8, 11, 13, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26, 27].indexOf(c - 0x3131) !== -1;
    if (c >= 48 && c <= 57) return [0, 1, 3, 6, 7, 8].indexOf(c - 48) !== -1;  // 영 일 삼 육 칠 팔
    return null;                                   // latin letters: leave the text alone
  }

  function koreanParticles(s) {
    s = s.replace(/([가-힣0-9])(은|는|이|가|을|를|과|와|으로|로)(?=[\s.,;:!?)\]…'"”]|$)/g,
      function (m, pre, p) {
        if (pre === undefined) return m;
        var jong = hasJong(pre);
        if (jong === null) return m;
        if (p === "은" || p === "는") return pre + (jong ? "은" : "는");
        if (p === "이" || p === "가") return pre + (jong ? "이" : "가");
        if (p === "을" || p === "를") return pre + (jong ? "을" : "를");
        if (p === "과" || p === "와") return pre + (jong ? "과" : "와");
        if (p === "으로" || p === "로") return pre + (jong && pre !== "로" ? "으로" : "로");
        return m;
      });
    /* "은(는)" style leftovers from machine translation */
    s = s.replace(/([가-힣0-9])(?:은\(는\)|는\(은\))/g, function (m, pre) {
      var j = hasJong(pre); return j === null ? m : pre + (j ? "은" : "는");
    });
    s = s.replace(/([가-힣0-9])(?:이\(가\)|가\(이\))/g, function (m, pre) {
      var j = hasJong(pre); return j === null ? m : pre + (j ? "이" : "가");
    });
    s = s.replace(/([가-힣0-9])(?:을\(를\)|를\(을\))/g, function (m, pre) {
      var j = hasJong(pre); return j === null ? m : pre + (j ? "을" : "를");
    });
    s = s.replace(/([가-힣0-9])(?:과\(와\)|와\(과\))/g, function (m, pre) {
      var j = hasJong(pre); return j === null ? m : pre + (j ? "과" : "와");
    });
    s = s.replace(/([가-힣0-9])(?:으로\(로\)|로\(으로\))/g, function (m, pre) {
      var j = hasJong(pre); return j === null ? m : pre + (j ? "으로" : "로");
    });
    return s.replace(/¬/g, "");
  }

  function loadTpl(code) {
    if (tpls[code]) return Promise.resolve(tpls[code]);
    return fetch(BASE + code + ".tpl.json?v=" + V, { cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("templates " + code + ": HTTP " + r.status);
        return r.json();
      })
      .then(function (list) {
        tpls[code] = tplIndex(list);
        return tpls[code];
      })
      .catch(function (err) {
        api.errors.push(String(err));
        tpls[code] = Object.create(null);
        return tpls[code];
      });
  }

  /* ------------------------------------------------------------- text nodes */
  function translateValue(raw) {
    var d = dicts[current];
    if (!d) return null;
    var key = norm(raw);
    if (key.length < 2 || !hasLetters(key)) return null;
    if (isEmailOrUrl(key)) return null;
    var lead = /^\s*/.exec(raw)[0];
    var trail = /\s*$/.exec(raw)[0];
    var hit = d[key];
    if (typeof hit === "string" && hit) return lead + tidy(hit) + trail;
    /* a quote the generator wrapped around a sentence it already had */
    var qm = /^([\u201c\u201d"'\u2018\u2019])([\s\S]+)([\u201c\u201d"'\u2018\u2019])$/.exec(key);
    if (qm) {
      var inner = d[norm(qm[2])];
      if (typeof inner === "string" && inner) return lead + qm[1] + tidy(inner) + qm[3] + trail;
    }
    /* numbers inside an otherwise identical sentence: the masked index */
    if (/\d/.test(key)) {
      var mk = key.replace(/\d+(?:[.,]\d+)?/g, "#");
      var cands = maskedIndex[mk];
      if (cands) {
        var nums = key.match(/\d+(?:[.,]\d+)?/g) || [];
        for (var i = 0; i < cands.length; i++) {
          var src = cands[i], tr = d[src];
          var srcNums = src.match(/\d+(?:[.,]\d+)?/g) || [];
          if (srcNums.length !== nums.length) continue;
          /* every source number must appear verbatim in the translation, or the
             substitution would leave the other row's numbers behind */
          var allPresent = true;
          for (var q = 0; q < srcNums.length; q++) {
            if (tr.indexOf(srcNums[q]) === -1) { allPresent = false; break; }
          }
          if (!allPresent) continue;
          var out = tr;
          for (var j = 0; j < srcNums.length; j++) out = out.split(srcNums[j]).join("\u0000" + j + "\u0000");
          for (var k2 = 0; k2 < nums.length; k2++) out = out.split("\u0000" + k2 + "\u0000").join(nums[k2]);
          return lead + tidy(out) + trail;
        }
      }
    }
    /* a sentence the generator assembled from literals + values */
    var tpl = applyTemplate(raw);
    if (tpl !== null) return tpl;
    /* last resort: translate the sentences of a long paragraph one by one */
    var parts = key.split(/(?<=[.!?])\s+/);
    if (parts.length > 1) {
      var hits = 0, outParts = [];
      for (var s2 = 0; s2 < parts.length; s2++) {
        var p2 = d[parts[s2]];
        if (typeof p2 === "string" && p2 && !isEmailOrUrl(parts[s2])) { outParts.push(p2); hits++; }
        else {
          var one = applyTemplate(parts[s2]);
          if (one !== null) { outParts.push(norm(one)); hits++; }
          else outParts.push(parts[s2]);
        }
      }
      if (hits === parts.length && parts.length > 1) {
        var joined = outParts.join(current === "zh" || current === "ja" ? "" : " ");
        if (badOutput(joined)) return null;
        return lead + joined + trail;
      }
    }
    return null;
  }

  function skipped(node) {
    var el = node.nodeType === 1 ? node : node.parentElement;
    while (el) {
      if (SKIP_TAGS[el.tagName]) return true;
      if (el.hasAttribute && el.hasAttribute("data-fp-i18n-skip")) return true;
      el = el.parentElement;
    }
    return false;
  }

  function walk(root) {
    if (!root) return;
    var doc = root.ownerDocument || root;
    var walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var batch = [];
    var node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      if (touched.has(node)) continue;
      batch.push(node);
    }
    for (var i = 0; i < batch.length; i++) {
      var n = batch[i];
      if (skipped(n)) continue;
      var out = translateValue(n.nodeValue);
      if (out === null) continue;
      originals.set(n, n.nodeValue);
      touched.add(n);
      lastWritten.set(n, out);
      n.nodeValue = out;
    }
  }

  function walkAttrs(root) {
    if (!root || !root.querySelectorAll) return;
    for (var a = 0; a < ATTRS.length; a++) {
      var attr = ATTRS[a];
      var els = root.querySelectorAll("[" + attr + "]");
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.hasAttribute("data-fp-i18n-skip") || skipped(el)) continue;
        var val = el.getAttribute(attr);
        if (!val || !val.trim() || !hasLetters(val)) continue;
        var out = translateValue(val);
        if (out === null || out === val) continue;
        el.setAttribute("data-fp-i18n-src-" + attr, val);
        el.setAttribute(attr, out.trim());
      }
    }
    var submits = root.querySelectorAll('input[type="submit"],input[type="button"]');
    for (var s = 0; s < submits.length; s++) {
      var e2 = submits[s];
      var v = e2.value;
      if (!v) continue;
      var o2 = translateValue(v);
      if (o2 && o2 !== v) { e2.setAttribute("data-fp-i18n-src-value", v); e2.value = o2.trim(); }
    }
  }

  function restoreAttrs() {
    var list = document.querySelectorAll("[data-fp-i18n-src-placeholder],[data-fp-i18n-src-title],[data-fp-i18n-src-aria-label],[data-fp-i18n-src-alt],[data-fp-i18n-src-value]");
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      for (var a = 0; a < ATTRS.length; a++) {
        var key = "data-fp-i18n-src-" + ATTRS[a];
        if (el.hasAttribute(key)) {
          el.setAttribute(ATTRS[a], el.getAttribute(key));
          el.removeAttribute(key);
        }
      }
      if (el.hasAttribute("data-fp-i18n-src-value")) {
        el.value = el.getAttribute("data-fp-i18n-src-value");
        el.removeAttribute("data-fp-i18n-src-value");
      }
    }
  }

  function applyHead() {
    var d = dicts[current];
    if (!d) return;
    if (d["@title"]) document.title = d["@title"];
    var md = document.querySelector('meta[name="description"]');
    if (md && d["@description"]) md.setAttribute("content", d["@description"]);
  }

  function restoreAll() {
    applying = true;
    originals.forEach(function (orig, node) {
      try { if (node && node.nodeType === 3) node.nodeValue = orig; } catch (e) { /* gone */ }
    });
    originals = new Map();
    touched = new WeakSet();
    lastWritten = new WeakMap();
    restoreAttrs();
    applying = false;
  }

  function applyAll() {
    if (current === "en") return;
    applying = true;
    try {
      walk(document.body);
      walkAttrs(document.body);
      applyHead();
    } catch (err) {
      api.errors.push(String(err));
    }
    applying = false;
  }

  /* ---------------------------------------------------------------- observer */
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(function () {
      pending = false;
      if (current !== "en" && dicts[current]) applyAll();
    }, 120);
  }

  function startObserver() {
    if (observer || !window.MutationObserver) return;
    observer = new MutationObserver(function (muts) {
      if (applying || current === "en") return;
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === "characterData") {
          var t = m.target;
          if (lastWritten.get(t) === t.nodeValue) continue;   // our own write
          if (lastWritten.has(t)) { touched.delete(t); originals.delete(t); lastWritten.delete(t); }
          schedule();
          return;
        } else if (m.addedNodes && m.addedNodes.length) {
          schedule();
          return;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  /* ---------------------------------------------------------------- switcher */
  function injectStyles() {
    if (document.getElementById("fp-lang-css")) return;
    var css = document.createElement("style");
    css.id = "fp-lang-css";
    css.textContent = [
      "#fp-lang-bar{display:flex;flex-wrap:nowrap;align-items:center;justify-content:flex-start;",
      "gap:4px;margin:2px auto 8px;padding:1px 2px 2px;max-width:100%;overflow-x:auto;overflow-y:hidden;",
      "scrollbar-width:none;-ms-overflow-style:none;-webkit-overflow-scrolling:touch;}",
      "#fp-lang-bar::-webkit-scrollbar{display:none;}",
      "#fp-lang-bar button{appearance:none;-webkit-appearance:none;flex:0 0 auto;border:1px solid rgba(255,215,0,.28);",
      "background:rgba(15,20,36,.75);color:#cbd5e1;font-weight:800;font-size:10.5px;line-height:1;",
      "letter-spacing:.2px;padding:5px 8px;border-radius:999px;cursor:pointer;",
      "font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans KR','Noto Sans JP','Noto Sans Devanagari','PingFang SC',sans-serif;",
      "white-space:nowrap;transition:border-color .15s,color .15s,background .15s;}",
      "#fp-lang-bar button:hover{border-color:rgba(255,215,0,.65);color:#fff;}",
      "#fp-lang-bar button[aria-current='true']{background:linear-gradient(135deg,#f59e0b,#d97706);",
      "border-color:#f59e0b;color:#1a1206;box-shadow:0 0 12px rgba(245,158,11,.45);}",
      "@media(max-width:430px){#fp-lang-bar{gap:3px;margin-bottom:6px;justify-content:center;}",
      "#fp-lang-bar button{font-size:9.5px;padding:4px 6px;}}",
      "html[lang='hi'] #fp-lang-bar button{font-family:ui-sans-serif,system-ui,'Noto Sans Devanagari',sans-serif;}"
    ].join("");
    document.head.appendChild(css);
  }

  function buildSwitcher() {
    if (document.getElementById("fp-lang-bar")) return;
    injectStyles();
    var bar = document.createElement("nav");
    bar.id = "fp-lang-bar";
    bar.setAttribute("data-fp-i18n-skip", "1");
    bar.setAttribute("aria-label", "Language / 언어 / 语言 / Idioma / 言語 / Langue / Sprache / भाषा");
    LANGS.forEach(function (l) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("data-lang", l.code);
      b.setAttribute("lang", l.html);
      b.title = l.name;
      b.textContent = l.label;
      b.addEventListener("click", function (ev) {
        ev.preventDefault();
        setLang(l.code, true);
      });
      bar.appendChild(b);
    });
    var header = document.querySelector("header") || document.querySelector(".container") || document.body;
    if (header.firstChild) header.insertBefore(bar, header.firstChild);
    else header.appendChild(bar);
    markActive();
  }

  function markActive() {
    var bar = document.getElementById("fp-lang-bar");
    if (!bar) return;
    var btns = bar.querySelectorAll("button[data-lang]");
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute("data-lang") === current;
      btns[i].setAttribute("aria-current", on ? "true" : "false");
      if (on && btns[i].scrollIntoView) {
        try { btns[i].scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) { /* old browser */ }
      }
    }
  }

  /* ------------------------------------------------------------------- setter */
  function setLang(code, remember) {
    if (!isCode(code)) code = "en";
    current = code;
    if (remember) { try { localStorage.setItem(STORE_KEY, code); } catch (e) { /* ignore */ } }
    var meta = null;
    for (var i = 0; i < LANGS.length; i++) if (LANGS[i].code === code) meta = LANGS[i];
    try { document.documentElement.lang = meta ? meta.html : code; } catch (e) { /* ignore */ }
    markActive();
    if (code === "en") { restoreAll(); document.title = api.title || document.title; return Promise.resolve(); }
    return Promise.all([loadDict(code), loadTpl(code)]).then(function (res) {
      if (!res[0] || current !== code) return;
      maskedIndex = buildMaskedIndex(res[0]);
      restoreAll();
      applyAll();
    });
  }

  /* --------------------------------------------------------------------- boot */
  function boot() {
    if (!api.title) api.title = document.title;
    api.LANGS = LANGS;
    api.setLang = setLang;
    api.getLang = function () { return current; };
    api.translate = function () { applyAll(); };
    buildSwitcher();
    startObserver();
    var initial = detect();
    if (initial !== "en") setLang(initial, true);
  }

  window.FP_I18N = api;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
