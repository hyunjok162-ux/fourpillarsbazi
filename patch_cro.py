import sys
p='index.html'
s=open(p,encoding='utf-8').read()
def rep(old,new,label,count=0):
    global s
    n=s.count(old)
    if n<1 or (count and n!=count):
        print('BAD(%d):'%n,label,repr(old[:80])); sys.exit(1)
    s=s.replace(old,new); print('ok:',label,n)

# ---- 1. buy bar: no resetting countdown, one line about what the buyer gets
rep('''      <div class="fp-bb-timer" id="fp-bb-timer">Limited-time · ends in <span id="fp-bb-clock">--:--:--</span></div>''',
'''      <div class="fp-bb-timer" id="fp-bb-timer">Unlocks instantly on screen + downloadable 13-page PDF</div>''','buy bar line')

rep('''  function tick() {
    var now = new Date();
    var mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    var left = Math.max(0, Math.floor((mid.getTime() - now.getTime()) / 1000));
    if (clock) {
      clock.textContent =
        ("0" + Math.floor(left / 3600)).slice(-2) + ":" +
        ("0" + Math.floor((left % 3600) / 60)).slice(-2) + ":" +
        ("0" + (left % 60)).slice(-2);
    }
    document.body.classList.toggle("fp-bb-hidden", blocked());''','''  function tick() {
    /* the old bar ran a clock that reset at midnight, so the same "limited
       time" came back every day. A buyer is told what is inside instead. */
    document.body.classList.toggle("fp-bb-hidden", blocked());''','buy bar tick')

# ---- 2. in-app browser guard for PDF saving
anchor = '''/* ---- download ----------------------------------------------------------- */
function download2027Dossier() {'''
rep(anchor, '''/* ---- in-app browsers ------------------------------------------------------
   Instagram, Facebook, KakaoTalk and the like run a WebView with no download
   shelf and no print dialog. A PDF request there looks broken, so say what to
   do instead of failing quietly. */
function fpInAppBrowser() {
  try {
    var ua = String(navigator.userAgent || "");
    return /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\\/|KAKAOTALK|NAVER|EverytimeApp/i.test(ua);
  } catch (e) { return false; }
}
function fpPdfBlockedNotice() {
  var msg = "Open in Safari or Chrome to save your PDF";
  try { if (typeof showToast === "function") { showToast(msg); return true; } } catch (e) {}
  try { alert(msg); } catch (e) {}
  return true;
}
window.fpInAppBrowser = fpInAppBrowser;

/* ---- download ----------------------------------------------------------- */
function download2027Dossier() {
  if (fpInAppBrowser()) { fpPdfBlockedNotice(); return; }''','in-app guard')

# ---- 3. clean share URLs
rep('''  function getShareUrl() {
    return 'https://fourpillarsbazi.com/?v=10';
  }''','''  /* a shared link carries the page, never a campaign tag or click id that a
     messenger or ad put in the address bar */
  function fpCleanShareUrl(href) {
    try {
      var u = new URL(href || window.location.href, window.location.origin);
      ["fbclid", "gclid", "dclid", "msclkid", "igshid", "mc_cid", "mc_eid", "ref", "ref_src", "si"].forEach(function (k) {
        u.searchParams.delete(k);
      });
      var keys = [];
      u.searchParams.forEach(function (v, k) { if (/^utm_/i.test(k)) keys.push(k); });
      keys.forEach(function (k) { u.searchParams.delete(k); });
      if (!u.searchParams.toString()) u.search = "";
      return u.origin + u.pathname + (u.search || "") + (u.hash || "");
    } catch (e) {
      return "https://fourpillarsbazi.com/";
    }
  }
  window.fpCleanShareUrl = fpCleanShareUrl;
  function getShareUrl() {
    return fpCleanShareUrl("https://fourpillarsbazi.com/");
  }''','share url')

open(p,'w',encoding='utf-8').write(s)
print('done')
