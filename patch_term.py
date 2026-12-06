import sys
p='index.html'
s=open(p,encoding='utf-8').read()
def rep(old,new,label,count=0):
    global s
    n=s.count(old)
    if n<1 or (count and n!=count):
        print('BAD(%d):'%n,label,repr(old[:90])); sys.exit(1)
    s=s.replace(old,new); print('ok:',label,n)

# 1) term boundaries: the calendar library must see the legal clock time, not the
#    true-solar time (which shifts an ipchun birth by half an hour); the hour
#    pillar alone is taken from the true-solar clock.
rep('''  const ec = Solar.fromYmdHms(y, m, d, noTime ? 12 : h, noTime ? 0 : mi, 0)
                  .getLunar().getEightChar();
  ec.setSect(2); // 23시대는 당일 일주 유지 (야자시 夜子時 정책)''','''  /* The solar terms are astronomical instants. Feeding the true-solar clock
     into the calendar library moved a birth at 18:00 KST on ipchun day back
     across the 17:27 boundary and kept the old year and month. The library
     gets the legal clock time; only the hour pillar is drawn from the true
     solar clock below. */
  var fpCK = null;
  if (!noTime && typeof fpClockField24 === "function") {
    try { fpCK = fpClockField24(); } catch (e) { fpCK = null; }
  }
  var clockH = fpCK ? fpCK.h : h, clockM = fpCK ? fpCK.m : mi;
  const ec = Solar.fromYmdHms(y, m, d, noTime ? 12 : clockH, noTime ? 0 : clockM, 0)
                  .getLunar().getEightChar();
  ec.setSect(2); // 23시대는 당일 일주 유지 (야자시 夜子時 정책)

  /* the hour pillar: branch from the true-solar clock, stem from the day stem.
     Under the 夜子時 policy the 23:xx hour still belongs to the same day, so its
     stem follows that same day too — the library alone advanced the stem while
     keeping the day, which printed a day/hour pair no reader could reconcile. */
  if (!noTime) {
    var HZ = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
    var HG = "甲乙丙丁戊己庚辛壬癸";
    var zi = Math.floor(((h % 24) + 1) / 2) % 12;
    var hourZhi = HZ[zi];
    var dayGan = ec.getDayGan();
    var dgi = HG.indexOf(dayGan);
    var hourGan = HG[((dgi % 5) * 2 + zi) % 10];
    var REL = function (dmc, sc) {
      var di = HG.indexOf(dmc), si = HG.indexOf(sc);
      var diff = ((Math.floor(si / 2) - Math.floor(di / 2) + 5) % 5);
      var samePol = (di % 2) === (si % 2);
      return [samePol ? "比肩" : "劫財", samePol ? "食神" : "傷官", samePol ? "偏財" : "正財",
              samePol ? "七殺" : "正官", samePol ? "偏印" : "正印"][diff];
    };
    var hourTG = REL(dayGan, hourGan);
    ec.getTimeZhi = function () { return hourZhi; };
    ec.getTimeGan = function () { return hourGan; };
    ec.getTime = function () { return hourGan + hourZhi; };
    ec.getTimeShiShenGan = function () { return hourTG; };
  }''','sajuFree term + hour')

# 2) cleaner: a stem phrase must not run into a branch word
rep('''      out = out.replace(/\\b(Yang|Yin) (Wood|Fire|Earth|Metal|Water)\\s+\\1 \\2\\b/g, "$1 $2");''',
'''      out = out.replace(/\\b(Yang|Yin) (Wood|Fire|Earth|Metal|Water)\\s+\\1 \\2\\b/g, "$1 $2");
      out = out.replace(/(Yang|Yin) (Wood|Fire|Earth|Metal|Water)(Rat|Ox|Tiger|Rabbit|Dragon|Snake|Horse|Goat|Monkey|Rooster|Dog|Pig|Boar)\\b/g, "$1 $2 $3");''','stem-branch spacing')
rep('''    "午": "Horse", "未": "Goat", "申": "Monkey", "酉": "Rooster", "戌": "Dog", "亥": "Pig"''',
'''    "午": "Horse", "未": "Goat", "申": "Monkey", "酉": "Rooster", "戌": "Dog", "亥": "Boar"''','branch naming')

# 3) the one copy string that used "undefined" as an adjective
rep('shared resources, undefined partnerships and pride','shared resources, unformed partnerships and pride','undefined partnerships')

open(p,'w',encoding='utf-8').write(s)
print('done')
