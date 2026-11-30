/* ==========================================================================
   The Four Pillars — multilingual layer
   --------------------------------------------------------------------------
   Seven languages: English (default), 한국어, 中文, Español, 日本語, Français,
   Deutsch. Nothing is sent anywhere: the dictionary for a language is a static
   JSON file next to this one, fetched once and kept in memory.

   Language is chosen in this order
       1. ?lang=ko (also en/zh/es/ja/fr/de)   — a shared link wins
       2. localStorage('fp_lang')             — what this visitor chose last
       3. navigator.languages                 — where the browser is from
       4. English

   How the page is translated
       · every text node is looked up by its exact, whitespace-normalised
         English string in the language dictionary
       · placeholder / title / aria-label / alt are looked up the same way
       · a MutationObserver re-runs the pass whenever the site renders new
         markup (chart result, tool cards, modals, calendar) so readings that
         are generated after load translate too
       · numbers, hanja, emoji and anything without a dictionary entry are
         left exactly as they are, so no existing logic is touched

   The switcher is injected into the page header and carries
   data-fp-i18n-skip so it never translates itself.
   ========================================================================== */
(function () {
  "use strict";

  var LANGS = [
    { code: "en", label: "EN", name: "English", html: "en" },
    { code: "ko", label: "한국어", name: "한국어", html: "ko" },
    { code: "zh", label: "中文", name: "简体中文", html: "zh-CN" },
    { code: "es", label: "ES", name: "Español", html: "es" },
    { code: "ja", label: "日本語", name: "日本語", html: "ja" },
    { code: "fr", label: "FR", name: "Français", html: "fr" },
    { code: "de", label: "DE", name: "Deutsch", html: "de" }
  ];
  var CODES = LANGS.map(function (l) { return l.code; });
  var STORE_KEY = "fp_lang";
  var BASE = "assets/i18n/";
  var ATTRS = ["placeholder", "title", "aria-label", "alt"];
  var SKIP_SEL = "[data-fp-i18n-skip]";
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, CANVAS: 1, CODE: 1, PRE: 1 };

  var current = "en";
  var dicts = {};            // code -> dictionary
  var loading = {};          // code -> Promise
  var originals = new Map(); // text node -> original string
  var attrOriginals = [];    // [{el, attr, value}]
  var touched = new WeakSet();
  var lastWritten = new WeakMap(); // text node -> the string we put there
  var applying = false;
  var pending = false;
  var timer = null;
  var observer = null;
  var api = { errors: [] };
  var maskedIndex = Object.create(null);   // "text with # for numbers" -> [source strings]
  var fragByLen = [];                      // [{len, map}] longest-first, for clause-level fallback

  function isCode(c) { return CODES.indexOf(c) !== -1; }
  function norm(s) { return String(s).replace(/\s+/g, " ").trim(); }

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
      if (l.indexOf("ko") === 0) return "ko";
      if (l.indexOf("zh") === 0) return "zh";
      if (l.indexOf("es") === 0) return "es";
      if (l.indexOf("ja") === 0) return "ja";
      if (l.indexOf("fr") === 0) return "fr";
      if (l.indexOf("de") === 0) return "de";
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

  function buildFragIndex(d) {
    var byLen = Object.create(null);
    for (var k in d) {
      if (k.length < 18 || k.indexOf(" ") === -1) continue;
      if (!/[A-Za-z]{3}/.test(k)) continue;
      if (k.length > 400) continue;
      (byLen[k.length] || (byLen[k.length] = Object.create(null)))[k] = 1;
    }
    return Object.keys(byLen).map(Number).sort(function (a, b) { return b - a; })
      .map(function (n) { return { len: n, map: byLen[n] }; });
  }

  function fragmentTranslate(key, d) {
    var covered = 0, out = "", i = 0, hits = 0;
    while (i < key.length) {
      var matched = false;
      for (var g = 0; g < fragByLen.length; g++) {
        var L = fragByLen[g].len;
        if (i + L > key.length) continue;
        var cand = key.substr(i, L);
        if (fragByLen[g].map[cand] && d[cand]) {
          out += d[cand];
          covered += L;
          hits += 1;
          i += L;
          matched = true;
          break;
        }
      }
      if (!matched) { out += key.charAt(i); i += 1; }
    }
    return { text: out, ratio: covered / key.length, hits: hits };
  }

  function loadDict(code) {
    if (dicts[code]) return Promise.resolve(dicts[code]);
    if (loading[code]) return loading[code];
    loading[code] = fetch(BASE + code + ".json", { cache: "force-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("dictionary " + code + ": HTTP " + r.status);
        return r.json();
      })
      .then(function (d) { dicts[code] = d; maskedIndex = buildMaskedIndex(d); fragByLen = buildFragIndex(d); return d; })
      .catch(function (err) { api.errors.push(String(err)); return null; });
    return loading[code];
  }

  /* ------------------------------------------------------------- text nodes */
  function translateValue(raw) {
    var d = dicts[current];
    if (!d) return null;
    var key = norm(raw);
    if (key.length < 2 || !/[A-Za-z]/.test(key)) return null;
    if (isEmailOrUrl(key)) return null;
    var hit = d[key];
    var lead = /^\s*/.exec(raw)[0];
    var trail = /\s*$/.exec(raw)[0];
    if (typeof hit === "string" && hit) return lead + hit + trail;
    /* numbers inside an otherwise identical sentence: try the masked index */
    if (/\d/.test(key)) {
      var mk = key.replace(/\d+(?:[.,]\d+)?/g, "#");
      var cands = maskedIndex[mk];
      if (cands) {
        var nums = key.match(/\d+(?:[.,]\d+)?/g) || [];
        for (var i = 0; i < cands.length; i++) {
          var src = cands[i], tr = d[src];
          var srcNums = src.match(/\d+(?:[.,]\d+)?/g) || [];
          if (srcNums.length !== nums.length) continue;
          var out = tr;
          for (var j = 0; j < srcNums.length; j++) out = out.replace(srcNums[j], "\u0000" + j + "\u0000");
          for (var k2 = 0; k2 < nums.length; k2++) out = out.split("\u0000" + k2 + "\u0000").join(nums[k2]);
          return lead + out + trail;
        }
      }
    }
    /* sentence by sentence: a paragraph that mixes fixed sentences with one
       unmatched clause still gets most of itself translated */
    var parts = key.split(/(?<=[.!?])\s+/);
    if (parts.length > 1) {
      var hits = 0, outParts = [];
      for (var s2 = 0; s2 < parts.length; s2++) {
        var p2 = d[parts[s2]];
        if (typeof p2 === "string" && p2 && !isEmailOrUrl(parts[s2])) { outParts.push(p2); hits++; }
        else outParts.push(parts[s2]);
      }
      if (hits >= 2 && hits / parts.length >= 0.5) {
        var joiner = " ";
        return lead + outParts.join(joiner) + trail;
      }
    }
    /* last resort: rebuild the paragraph clause by clause from what we do have */
    if (key.length >= 60) {
      var frag = fragmentTranslate(key, d);
      if (frag.hits >= 2 && frag.ratio >= 0.55) return lead + frag.text + trail;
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
        if (!val || !val.trim() || !/[A-Za-z]/.test(val)) continue;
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
      "#fp-lang-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:4px;margin:2px auto 8px;padding:0 2px;max-width:100%;}",
      "#fp-lang-bar button{appearance:none;-webkit-appearance:none;border:1px solid rgba(255,215,0,.28);background:rgba(15,20,36,.75);color:#cbd5e1;",
      "font-weight:800;font-size:10.5px;line-height:1;letter-spacing:.2px;padding:5px 8px;border-radius:999px;cursor:pointer;",
      "font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans KR','Noto Sans JP','PingFang SC',sans-serif;",
      "white-space:nowrap;transition:border-color .15s,color .15s,background .15s;}",
      "#fp-lang-bar button:hover{border-color:rgba(255,215,0,.65);color:#fff;}",
      "#fp-lang-bar button[aria-current='true']{background:linear-gradient(135deg,#f59e0b,#d97706);border-color:#f59e0b;color:#1a1206;box-shadow:0 0 12px rgba(245,158,11,.45);}",
      "@media(max-width:430px){#fp-lang-bar{gap:3px;margin-bottom:6px;}#fp-lang-bar button{font-size:10px;padding:4px 6.5px;}}"
    ].join("");
    document.head.appendChild(css);
  }

  function buildSwitcher() {
    if (document.getElementById("fp-lang-bar")) return;
    injectStyles();
    var bar = document.createElement("nav");
    bar.id = "fp-lang-bar";
    bar.setAttribute("data-fp-i18n-skip", "1");
    bar.setAttribute("aria-label", "Language / 언어 / 语言 / Idioma / 言語 / Langue / Sprache");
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
    return loadDict(code).then(function (d) {
      if (!d || current !== code) return;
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
