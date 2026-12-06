import sys
p='index.html'
s=open(p,encoding='utf-8').read()
def rep(old,new,label):
    global s
    n=s.count(old)
    if n!=1:
        print('BAD(%d):'%n, label, repr(old[:90])); sys.exit(1)
    s=s.replace(old,new)
    print('ok:',label)

# ---- helper
rep('''    function fpQualScore(v) {
      const n = Number(v) || 0;
      if (n >= 78) return "Very high";
      if (n >= 62) return "High";
      if (n >= 46) return "Medium";
      if (n >= 30) return "Low";
      return "Very low";
    }''','''    function fpQualScore(v) {
      const n = Number(v) || 0;
      if (n >= 78) return "Very high";
      if (n >= 62) return "High";
      if (n >= 46) return "Medium";
      if (n >= 30) return "Low";
      return "Very low";
    }
    /* the same six steps in lower case, for a sentence that carries the word */
    function fpHundred(v) {
      const n = Number(v) || 0;
      if (n >= 78) return "very high";
      if (n >= 62) return "high";
      if (n >= 46) return "medium";
      if (n >= 30) return "low";
      return "very low";
    }
    window.fpHundred = fpHundred;''', 'fpHundred helper')

# ---- compat score
rep('''<span id="compat-score">74</span>''','''<span id="compat-score">Strong</span>''','compat markup number')
rep('''  scoreEl.innerText = score + " / 100";''','''  scoreEl.innerText = fpQualScore(score);''','compat score text')

# ---- 2027
rep('''<div class="fp27-stat-v">' + R.average + '<span style="font-size:11px;color:#64748b;">/100</span></div>''',
    '''<div class="fp27-stat-v">' + fpQualScore(R.average) + '</div>''','fp27 average')
rep('''return m.gz + " (" + m.monthsLabel + ", " + m.gauge + "/100)"; })''',
    '''return m.gz + " (" + m.monthsLabel + ", " + fpHundred(m.gauge) + ")"; })''','fp27 light months')
rep('''["AVERAGE MONTH", R.average + " / 100", "across all twelve months"]''',
    '''["AVERAGE MONTH", fpQualScore(R.average), "across all twelve months"]''','pdf average')
rep('''R.best[0].monthsLabel + " · " + R.best[0].gauge + "/100"''',
    '''R.best[0].monthsLabel + " · " + fpHundred(R.best[0].gauge)''','pdf best')
rep('''R.worst[0].monthsLabel + " · " + R.worst[0].gauge + "/100"''',
    '''R.worst[0].monthsLabel + " · " + fpHundred(R.worst[0].gauge)''','pdf worst')
rep('''doc.textRight(m.gauge + "/100  ·  " + m.stars + "/5"''',
    '''doc.textRight(fpHundred(m.gauge) + "  ·  " + m.stars + "/5"''','pdf month right')
rep('''return m.gzEn + " (" + m.monthsLabel + "), " + m.gauge + "/100"; })''',
    '''return m.gzEn + " (" + m.monthsLabel + "), " + fpHundred(m.gauge); })''','pdf keep light')
rep('''doc.text(m.tgEn + " · " + m.gauge + "/100"''',
    '''doc.text(m.tgEn + " · " + fpHundred(m.gauge)''','pdf table gauge')
rep('''doc.text(String(m.gauge), x + 4, barTop + 86, 6.4, false, FP27C.muted);''',
    '''doc.text(fpHundred(m.gauge), x + 4, barTop + 86, 6.4, false, FP27C.muted);''','pdf bar label')

# ---- love
rep('''". The month runs at " + w.gauge + "/100 for your chart"''',
    '''". The month runs at a " + fpHundred(w.gauge) + " level for your chart"''','love month level')
rep('''"Your chart\\'s gauge for that month is " + w.month.gauge + "/100. "''',
    '''"For your chart that month reads " + fpHundred(w.month.gauge) + ". "''','love gauge sentence')
rep('''" against your chart at " + w.month.gauge + "/100. "''',
    '''" against your chart at a " + fpHundred(w.month.gauge) + " level. "''','love launch level')

# ---- wealth
rep('''title: c.title + " · " + c.score + "/100",''',
    '''title: c.title + " · " + fpHundred(c.score),''','wealth channel score')

# ---- year list: 2026..2016 + keep it current
rep('''            <option value="2015">2015</option>''','''            <option value="2026">2026</option>
            <option value="2025">2025</option>
            <option value="2024">2024</option>
            <option value="2023">2023</option>
            <option value="2022">2022</option>
            <option value="2021">2021</option>
            <option value="2020">2020</option>
            <option value="2019">2019</option>
            <option value="2018">2018</option>
            <option value="2017">2017</option>
            <option value="2016">2016</option>
            <option value="2015">2015</option>''','year list')

rep('''  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", schedule);
  else schedule();
  window.addEventListener("load", schedule);''','''  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", schedule);
  else schedule();
  window.addEventListener("load", schedule);''','(noop anchor)')

# dynamically keep the birth-year list up to this year
anchor = '''<script id="fp-read-clean">'''
add = '''<script id="fp-year-topup">
/* the birth-year list must not stop at the year the page was written */
(function () {
  function topUp() {
    var sel = document.getElementById("byear");
    if (!sel) return;
    var max = new Date().getFullYear();
    var has = {};
    for (var i = 0; i < sel.options.length; i++) has[sel.options[i].value] = true;
    var first = sel.options[1];
    for (var y = max; y >= 1940; y--) {
      if (has[String(y)]) continue;
      var o = document.createElement("option");
      o.value = String(y); o.textContent = String(y);
      sel.insertBefore(o, first || null);
      first = o;
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", topUp);
  else topUp();
})();
</script>
'''
i = s.rfind('</body>')
s = s[:i] + add + s[i:]

open(p,'w',encoding='utf-8').write(s)
print('done')
