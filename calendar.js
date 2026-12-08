/* The calendar. Loaded after app.js. It owns its own markup and styles and reaches the
   rest of the app through a few hooks in app.js: the slim "Today" line on the home page
   (calendarStripHTML), the header icon (calMarkHTML) and the calendar screen
   (calendarPanel, shown when state.tab is 'calendar').

   Dates come from two places and are merged:
     - optional `born` / `died` on any silsila, biography, Ottoman or turuq piece, and
     - standalone events in content/calendar/ for anything without a piece
       (people with no entry, occasions, history).
   Format and examples: content/README.md ("The calendar"). A date is Hijri
   ({"month":3,"day":12,"year":1318}), Gregorian ("YYYY-MM-DD"), or both. Hijri wins when
   both are given, because an urs is kept by the Hijri date. The year is optional; without
   it the date simply recurs every year.

   Hijri dates for the grid are computed on the device (Intl's Umm al-Qura calendar, with
   the tabular civil calendar as a fallback), so this needs no network. They can differ by
   a day from a printed or locally sighted calendar; stored dates are never computed. */
(function(){
  var MONTHS = [
    ['Muḥarram','محرم'],['Ṣafar','صفر'],['Rabīʿ al-Awwal','ربيع الأول'],['Rabīʿ al-Thānī','ربيع الآخر'],
    ['Jumādā al-Ūlā','جمادى الأولى'],['Jumādā al-Ākhira','جمادى الآخرة'],['Rajab','رجب'],['Shaʿbān','شعبان'],
    ['Ramaḍān','رمضان'],['Shawwāl','شوال'],['Dhū al-Qaʿda','ذو القعدة'],['Dhū al-Ḥijja','ذو الحجة']];
  var GMON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var GMON_LONG = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  var WDAY = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  var KINDS = { urs:'Urs', birth:'Birth', occasion:'Occasion', history:'History' };
  var OPEN = { c:'openSilsila', g:'openBiography', o:'openOttoman', t:'openTuruq', h:'openSohbet' };

  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function noon(y, m, d){ return new Date(y, m, d, 12); }
  function addDays(g, n){ return noon(g.getFullYear(), g.getMonth(), g.getDate() + n); }

  /* Hijri date of a Gregorian Date. */
  var FMT = null;
  ['islamic-umalqura','islamic-civil'].some(function(cal){
    try {
      var f = new Intl.DateTimeFormat('en-u-ca-' + cal + '-nu-latn', { day:'numeric', month:'numeric', year:'numeric' });
      var t = f.formatToParts(noon(2026, 5, 1)), ok = {};
      t.forEach(function(p){ ok[p.type] = parseInt(p.value, 10); });
      if(ok.year > 1300 && ok.year < 1600 && ok.month >= 1 && ok.month <= 12){ FMT = f; return true; }
    } catch(e){}
    return false;
  });
  function tabular(date){                       /* the civil (arithmetical) Islamic calendar */
    var jdn = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000) + 2440588;
    var l = jdn - 1948440 + 10632, n = Math.floor((l - 1) / 10631);
    l = l - 10631 * n + 354;
    var j = (Math.floor((10985 - l) / 5316)) * (Math.floor((50 * l) / 17719)) + (Math.floor(l / 5670)) * (Math.floor((43 * l) / 15238));
    l = l - (Math.floor((30 - j) / 15)) * (Math.floor((17719 * j) / 50)) - (Math.floor(j / 16)) * (Math.floor((15238 * j) / 43)) + 29;
    var m = Math.floor((24 * l) / 709), d = l - Math.floor((709 * m) / 24);
    return { y: 30 * n + j - 30, m: m, d: d };
  }
  function rawHijri(date){
    if(FMT){
      var o = {};
      FMT.formatToParts(date).forEach(function(p){ if(p.type === 'day' || p.type === 'month' || p.type === 'year') o[p.type] = parseInt(p.value, 10); });
      if(o.year && o.month && o.day) return { y:o.year, m:o.month, d:o.day };
    }
    return tabular(date);
  }
  /* "Change by a day": a locally sighted calendar can run a day behind Umm al-Qura. The reader's
     choice (-1, 0 or +1) is kept on this device and applied everywhere a Hijri date is worked out. */
  var OFF_KEY = 'cal-offset', OFFSET = 0;
  try { var so = parseInt(localStorage.getItem(OFF_KEY), 10); if(so === -1 || so === 1) OFFSET = so; } catch(e){}
  function hijriOf(date){ return rawHijri(OFFSET ? addDays(date, OFFSET) : date); }
  function gText(g){ return g.getDate() + ' ' + GMON[g.getMonth()] + ' ' + g.getFullYear(); }
  function hText(h, withYear){ return h.d + ' ' + MONTHS[h.m - 1][0] + (withYear === false ? '' : ' ' + h.y + ' AH'); }

  /* ---- events ---- */
  function parseG(s){
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? { y:+m[1], m:+m[2], d:+m[3] } : null;
  }
  function normDate(src){
    if(!src || typeof src !== 'object') return null;
    var h = null, g = parseG(src.gregorian);
    if(src.hijri && +src.hijri.month >= 1 && +src.hijri.month <= 12 && +src.hijri.day >= 1 && +src.hijri.day <= 30)
      h = { m:+src.hijri.month, d:+src.hijri.day, y: src.hijri.year ? +src.hijri.year : null };
    if(!h && !g) return null;
    return { h:h, g:g, approx:!!src.approx };
  }
  function stripNum(t){ return String(t || '').replace(/^\s*\d+\s*·\s*/, ''); }
  var EVENTS = null;
  function events(){
    if(EVENTS) return EVENTS;
    var out = [];
    (typeof CALENDAR_EVENTS !== 'undefined' ? CALENDAR_EVENTS : []).forEach(function(e){
      var dt = normDate(e);
      if(!dt || !KINDS[e.kind]){ console.warn('Calendar: skipped an event with a missing or invalid date or kind:', e && e.titleEnglish); return; }
      out.push({ kind:e.kind, title:e.titleEnglish, ar:e.titleArabic || '', note:e.note || '', dt:dt, open:null });
    });
    Object.keys(OPEN).forEach(function(k){
      var arr = (typeof arrayOf === 'function') ? arrayOf(k) : null;
      (arr || []).forEach(function(p, idx){
        [['born','birth'],['died','urs']].forEach(function(pair){
          if(!p[pair[0]]) return;
          var dt = normDate(p[pair[0]]);
          if(!dt){ console.warn('Calendar: invalid ' + pair[0] + ' date on', p.titleEnglish); return; }
          out.push({ kind:pair[1], title:stripNum(p.titleEnglish), ar:p.titleArabic || '', note:'', dt:dt, open:{ kind:k, idx:idx } });
        });
      });
    });
    EVENTS = out;
    return out;
  }
  function eventsOn(h, g, filt){
    return events().filter(function(e){
      if(filt && !filt[e.kind]) return false;
      return e.dt.h ? (e.dt.h.m === h.m && e.dt.h.d === h.d) : (e.dt.g.m === g.getMonth() + 1 && e.dt.g.d === g.getDate());
    });
  }
  function ago(e, h, g){
    var n = e.dt.h && e.dt.h.y ? h.y - e.dt.h.y : (!e.dt.h && e.dt.g.y ? g.getFullYear() - e.dt.g.y : null);
    return (n && n > 0) ? n + (n === 1 ? ' year' : ' years') : '';
  }
  function eventDate(e){
    var parts = [];
    if(e.dt.h) parts.push(e.dt.h.d + ' ' + MONTHS[e.dt.h.m - 1][0] + (e.dt.h.y ? ' ' + e.dt.h.y + ' AH' : ''));
    if(e.dt.g) parts.push(e.dt.g.d + ' ' + GMON[e.dt.g.m - 1] + ' ' + e.dt.g.y);
    return (e.dt.approx ? 'c. ' : '') + parts.join(' · ');
  }

  /* ---- state ---- */
  var st = null;
  function monthLen(first){
    var h0 = hijriOf(first), n = 1;
    while(n < 31 && hijriOf(addDays(first, n)).m === h0.m) n++;
    return n;
  }
  function setMonthFrom(first){
    var h = hijriOf(first);
    st.first = first; st.y = h.y; st.m = h.m; st.len = monthLen(first);
  }
  function today(){ var t = new Date(); return noon(t.getFullYear(), t.getMonth(), t.getDate()); }
  function init(){
    var t = today(), h = hijriOf(t);
    st = { filt:{ urs:true, birth:true, occasion:true, history:true }, sel:h.d - 1, list:[], view:'today', vy:h.y, offOpen:false, md:null, moonTimer:null };
    setMonthFrom(addDays(t, -(h.d - 1)));
  }

  /* ---- views ---- */
  /* The tile takes the colour of its most important date (urs, then birth, occasion, history), the same colours as the filter chips. */
  function mainKind(list){
    var order = ['urs','birth','occasion','history'];
    for(var i = 0; i < order.length; i++) for(var j = 0; j < list.length; j++) if(list[j].kind === order[i]) return order[i];
    return list[0].kind;
  }
  function eventRow(e, h, g, key){
    var a = ago(e, h, g);
    var inner = '<span class="cal-pill k-' + e.kind + '">' + KINDS[e.kind] + '</span>'
      + '<span class="cal-ev-t"><b>' + esc(e.title) + '</b>' + (e.ar ? '<span class="cal-ev-ar">' + esc(e.ar) + '</span>' : '')
      + '<small>' + esc(eventDate(e)) + (a ? ' · ' + a + ' ago' : '') + '</small>'
      + (e.note ? '<small>' + esc(e.note) + '</small>' : '') + '</span>' + (e.open ? '<span class="cal-chev">›</span>' : '');
    if(!e.open) return '<div class="cal-ev">' + inner + '</div>';
    st.list.push(e);
    return '<button type="button" class="cal-ev" onclick="calOpen(' + (st.list.length - 1) + ')">' + inner + '</button>';
  }
  function monthBody(){
    st.list = [];
    var t = today(), th = hijriOf(t);
    var last = addDays(st.first, st.len - 1);
    var span = (st.first.getMonth() === last.getMonth() ? GMON_LONG[st.first.getMonth()] : GMON[st.first.getMonth()] + ' – ' + GMON[last.getMonth()])
      + ' ' + (st.first.getFullYear() === last.getFullYear() ? last.getFullYear() : st.first.getFullYear() + ' – ' + last.getFullYear());
    var h = '<div class="cal-head"><button type="button" class="cal-nav" onclick="calNav(-1)" aria-label="Previous month">‹</button>'
      + '<div class="cal-title"><b>' + MONTHS[st.m - 1][0] + ' ' + st.y + ' AH</b><span class="cal-ar">' + MONTHS[st.m - 1][1] + '</span><small>' + span + '</small></div>'
      + '<button type="button" class="cal-nav" onclick="calNav(1)" aria-label="Next month">›</button></div>'
      + '<div class="cal-bar"><button type="button" class="cal-today" onclick="calToday()">Today</button><div class="cal-chips">'
      + Object.keys(KINDS).map(function(k){ return '<button type="button" class="cal-chip k-' + k + (st.filt[k] ? ' on' : '') + '" aria-pressed="' + !!st.filt[k] + '" onclick="calFilter(\'' + k + '\')">' + KINDS[k] + '</button>'; }).join('')
      + '</div></div>';
    h += '<div class="cal-grid" role="grid">' + WDAY.map(function(d){ return '<div class="cal-wd" role="columnheader">' + d + '</div>'; }).join('');
    for(var b = 0; b < st.first.getDay(); b++) h += '<div class="cal-blank"></div>';
    for(var i = 0; i < st.len; i++){
      var g = addDays(st.first, i), hh = { y:st.y, m:st.m, d:i + 1 }, ev = eventsOn(hh, g, st.filt);
      var isToday = g.getTime() === t.getTime();
      h += '<button type="button" role="gridcell" class="cal-day' + (isToday ? ' today' : '') + (i === st.sel ? ' sel' : '') + (ev.length ? ' has k-' + mainKind(ev) : '') + '" onclick="calPick(' + i + ')"'
        + ' aria-label="' + esc(hText(hh) + ', ' + gText(g) + (ev.length ? ', ' + ev.length + (ev.length === 1 ? ' date' : ' dates') : '')) + '">'
        + '<span class="h">' + (i + 1) + '</span><span class="g">' + (g.getDate() === 1 || i === 0 ? g.getDate() + ' ' + GMON[g.getMonth()] : g.getDate()) + '</span>' + '</button>';
    }
    h += '</div>';
    var sg = addDays(st.first, st.sel), sh = { y:st.y, m:st.m, d:st.sel + 1 }, sev = eventsOn(sh, sg, st.filt);
    h += '<section class="cal-sec"><h2>' + WDAY[sg.getDay()] + ' ' + gText(sg) + '<small>' + hText(sh) + '</small></h2>'
      + (sev.length ? sev.map(function(e){ return eventRow(e, sh, sg); }).join('') : '<p class="cal-none">No dates on this day.</p>') + '</section>';
    var month = [];
    for(var j = 0; j < st.len; j++){
      var gj = addDays(st.first, j), hj = { y:st.y, m:st.m, d:j + 1 };
      eventsOn(hj, gj, st.filt).forEach(function(e){ month.push({ e:e, h:hj, g:gj }); });
    }
    h += '<section class="cal-sec"><h2>This month</h2>'
      + (month.length ? month.map(function(x){ return '<div class="cal-mrow"><span class="cal-md">' + x.h.d + '<small>' + x.g.getDate() + ' ' + GMON[x.g.getMonth()] + '</small></span>' + eventRow(x.e, x.h, x.g) + '</div>'; }).join('')
        : '<p class="cal-none">Nothing recorded this month yet.</p>') + '</section>';
    return h;
  }
  /* ---- moon ---- */
  var SYN = 29.530588853;
  function moonInfo(date){
    var jd = date.getTime() / 86400000 + 2440587.5;
    var age = (((jd - 2451550.1) % SYN) + SYN) % SYN, p = age / SYN;
    var lit = Math.round((1 - Math.cos(2 * Math.PI * p)) / 2 * 100);
    var name = age < 1.85 ? 'New moon' : age < 5.54 ? 'Waxing crescent' : age < 9.23 ? 'First quarter' : age < 12.92 ? 'Waxing gibbous'
      : age < 16.61 ? 'Full moon' : age < 20.3 ? 'Waning gibbous' : age < 23.99 ? 'Last quarter' : age < 27.68 ? 'Waning crescent' : 'New moon';
    return { p:p, lit:lit, name:name };
  }
  /* A phase as a picture: the lit part is an arc and an ellipse (seen from the northern hemisphere);
     with an id it also gets faint craters so the large moon does not look flat. */
  var CRATERS = [[14,15,5],[26,11,3.4],[29,25,6],[15,29,4.2],[22,20,3],[10,24,2.6],[32,17,2.4],[21,33,2.8]];
  function moonSVG(size, p, id){
    var r = 20, c = 22, k = Math.cos(2 * Math.PI * p), rx = Math.abs(k) * r, d;
    if(p < 0.5) d = 'M' + c + ' ' + (c - r) + ' A' + r + ' ' + r + ' 0 0 1 ' + c + ' ' + (c + r) + ' A' + rx.toFixed(2) + ' ' + r + ' 0 0 ' + (k > 0 ? 0 : 1) + ' ' + c + ' ' + (c - r) + ' Z';
    else d = 'M' + c + ' ' + (c - r) + ' A' + r + ' ' + r + ' 0 0 0 ' + c + ' ' + (c + r) + ' A' + rx.toFixed(2) + ' ' + r + ' 0 0 ' + (k > 0 ? 1 : 0) + ' ' + c + ' ' + (c - r) + ' Z';
    var extra = { dark:'', lit:'' };
    if(id){
      extra.dark = '<g>' + CRATERS.map(function(q){ return '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="' + q[2] + '" fill="#26352d" opacity=".75"/>'; }).join('') + '</g>';
      extra.lit = '<clipPath id="mc' + id + '"><path d="' + d + '"/></clipPath><g clip-path="url(#mc' + id + ')">'
        + CRATERS.map(function(q){ return '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="' + q[2] + '" fill="#8e8870" opacity=".3"/>'; }).join('') + '</g>';
    }
    return '<svg class="cal-moon" viewBox="0 0 44 44" width="' + size + '" height="' + size + '" aria-hidden="true"><circle cx="22" cy="22" r="20" fill="#16231d" stroke="rgba(255,255,255,.18)"/>' + extra.dark + '<path d="' + d + '" fill="#ece5c9"/>' + extra.lit + '</svg>';
  }
  var MABB = ['MUH','SAF','RAB I','RAB II','JUM I','JUM II','RAJ','SHA','RAM','SHW','DHQ','DHH'];
  var WD_LONG = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  function arDate(date){
    try { return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-arab', { weekday:'long', day:'numeric', month:'long', year:'numeric' }).format(OFFSET ? addDays(date, OFFSET) : date); } catch(e){ return ''; }
  }
  function sdate(g){ return WD_LONG[g.getDay()] + ' ' + g.getDate() + ' ' + GMON[g.getMonth()]; }
  function inDays(n){ return n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'; }
  function evTitle(e){ return (e.kind === 'urs' ? 'Urs of ' : '') + e.title; }
  var ALL = { urs:true, birth:true, occasion:true, history:true };
  /* The next dates after today, soonest first (scans up to a year and a bit ahead). */
  function upcoming(limit){
    var t = today(), out = [];
    for(var i = 1; i <= 400 && out.length < limit; i++){
      var g = addDays(t, i), h = hijriOf(g);
      eventsOn(h, g, ALL).forEach(function(e){ if(out.length < limit) out.push({ e:e, g:g, h:h, n:i }); });
    }
    return out;
  }
  function nextMonthLine(t, h){
    var first = addDays(t, -(h.d - 1)), left = monthLen(first) - h.d + 1;
    return MONTHS[h.m % 12][0] + ' ' + inDays(left);
  }

  /* ---- the moon-phase view ---- */
  var KEYN = ['New moon', 'First quarter', 'Full moon', 'Last quarter'];
  function keyMoment(k){ return new Date((2451550.1 + k * SYN / 4 - 2440587.5) * 86400000); }
  function keyAround(date){
    var end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59);
    var k = Math.floor(((end.getTime() / 86400000 + 2440587.5) - 2451550.1) / (SYN / 4));
    return { cur:{ k:k, at:keyMoment(k) }, next:{ k:k + 1, at:keyMoment(k + 1) } };
  }
  function keyName(k){ return KEYN[((k % 4) + 4) % 4]; }
  function evening(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 18); }
  function sameDay(a, b){ return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function keyCard(label, key, cls){
    var d = noon(key.at.getFullYear(), key.at.getMonth(), key.at.getDate()), h = hijriOf(d);
    return '<div class="cm-card' + (cls ? ' ' + cls : '') + '">' + (label ? '<span class="cm-tag">' + label + '</span>' : '')
      + moonSVG(64, (((key.k % 4) + 4) % 4) / 4) + '<b>' + keyName(key.k) + '</b><small>' + esc(sdate(d)) + '</small><small>' + h.d + ' ' + esc(MONTHS[h.m - 1][0]) + '</small></div>';
  }
  function moonHTML(){
    var d = st.md, h = hijriOf(d), m = moonInfo(evening(d)), first = addDays(d, -(h.d - 1)), len = monthLen(first), last = addDays(first, len - 1);
    var keys = {}, k0 = keyAround(first).cur.k;
    for(var k = k0; k <= k0 + 6; k++){ var km = keyMoment(k); keys[km.getFullYear() + '-' + km.getMonth() + '-' + km.getDate()] = true; }
    var ticks = '', strip = '', mx = 0, my = 0;
    for(var i = 0; i < len; i++){
      var g = addDays(first, i), mi = moonInfo(evening(g)), sel = (i === h.d - 1), key = keys[g.getFullYear() + '-' + g.getMonth() + '-' + g.getDate()];
      var th = Math.PI * (1 - i / (len - 1)), x = 160 + 135 * Math.cos(th), y = 172 - 140 * Math.sin(th);
      if(sel){ mx = x; my = y; }
      ticks += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (key ? 4 : 2.4) + '" fill="' + (key ? '#e6c97a' : 'rgba(236,229,201,' + (0.25 + mi.lit / 140).toFixed(2) + ')') + '"/>'
        + '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="10" fill="transparent" onclick="calMoonPick(' + i + ')"/>';
      strip += '<button type="button" class="cm-cell' + (sel ? ' sel' : '') + (key ? ' key' : '') + '" onclick="calMoonPick(' + i + ')">' + moonSVG(38, mi.p) + '<b>' + (i + 1) + '</b><small>' + g.getDate() + ' ' + GMON[g.getMonth()] + '</small></button>';
    }
    var ka = keyAround(d);
    return '<h2 class="cm-h">Follow the moon</h2>'
      + '<div class="cm-sky"><div class="cm-arch"><svg viewBox="0 0 320 200" aria-hidden="true">'
      + '<path d="M25 172 A135 140 0 0 1 295 172" fill="none" stroke="rgba(230,201,122,.45)" stroke-width="1.2" stroke-dasharray="3 5"/>'
      + '<line x1="10" y1="172" x2="310" y2="172" stroke="rgba(230,201,122,.35)" stroke-width="1"/>' + ticks + '</svg>'
      + '<span class="cm-mark" style="left:' + (mx / 320 * 100).toFixed(2) + '%;top:' + (my / 200 * 100).toFixed(2) + '%">' + moonSVG(86, m.p, 'big') + '</span>'
      + '<span class="cm-end l">' + first.getDate() + ' ' + GMON[first.getMonth()] + '</span><span class="cm-end r">' + last.getDate() + ' ' + GMON[last.getMonth()] + '</span></div>'
      + '<div class="cm-date"><b>' + h.d + ' ' + esc(MONTHS[h.m - 1][0]) + ' ' + h.y + '</b><small>' + esc(sdate(d)) + ' · ' + esc(m.name) + ' · ' + m.lit + '% lit</small></div>'
      + '<div class="cm-ctl"><button type="button" onclick="calMoonStep(-1)" aria-label="Back a day">‹</button><button type="button" class="pl" onclick="calMoonPlay()" aria-label="' + (st.moonTimer ? 'Pause' : 'Play the month') + '">' + (st.moonTimer ? '❚❚' : '▶') + '</button><button type="button" onclick="calMoonStep(1)" aria-label="Forward a day">›</button></div></div>'
      + '<p class="cal-none cm-note">Shown at about 6 pm each day. Gold marks the quarters, the full moon and the new moon.</p>'
      + '<div class="cm-strip">' + strip + '</div>'
      + '<div class="cm-cards">' + keyCard('Latest phase', ka.cur, 'now') + keyCard('Next phase', ka.next, '') + '</div>'
      + '<p class="cal-foot">Phases follow the average lunar cycle, so they can differ a little from an almanac. The Islamic month itself begins with the sighting of the new crescent.</p>';
  }
  function moonBody(){ return '<button type="button" class="cal-link cm-back" onclick="calView(\'today\')">‹ Today</button><div id="cal-moon">' + moonHTML() + '</div>'; }
  function moonRefresh(){
    var el = document.getElementById('cal-moon'); if(!el) return false;
    el.innerHTML = moonHTML();
    var sp = el.querySelector('.cm-strip'), c = sp && sp.querySelector('.sel');
    if(c) sp.scrollLeft = c.offsetLeft - sp.clientWidth / 2 + c.clientWidth / 2;
    return true;
  }
  function moonStop(){ if(st && st.moonTimer){ clearInterval(st.moonTimer); st.moonTimer = null; } }

  /* ---- Today / Month / Year ---- */
  function tabs(){
    return '<div class="cal-tabs" role="tablist">' + [['today','Today'],['month','Month'],['year','Year']].map(function(x){
      return '<button type="button" role="tab" aria-selected="' + (st.view === x[0]) + '" class="' + (st.view === x[0] ? 'on' : '') + '" onclick="calView(\'' + x[0] + '\')">' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function upRow(u){
    st.list.push(u.e);
    var inner = '<span class="cl-dot k-' + u.e.kind + '"></span><span class="cal-ev-t"><b>' + esc(evTitle(u.e)) + '</b><small>' + u.h.d + ' ' + esc(MONTHS[u.h.m - 1][0]) + ' · ' + esc(sdate(u.g)) + ' · ' + inDays(u.n) + '</small></span>' + (u.e.open ? '<span class="cal-chev">›</span>' : '');
    return u.e.open ? '<button type="button" class="cl-row" onclick="calOpen(' + (st.list.length - 1) + ')">' + inner + '</button>' : '<div class="cl-row">' + inner + '</div>';
  }
  function todayBody(){
    st.list = [];
    var t = today(), h = hijriOf(t), m = moonInfo(new Date());
    var evNow = eventsOn(h, t, ALL);
    var out = '<section class="cal-sky"><div class="sk-top"><span class="sk-med"><b>' + h.d + '</b></span>'
      + '<span class="sk-txt"><b>' + esc(MONTHS[h.m - 1][0]) + '</b><small>' + h.y + ' AH · ' + esc(WD_LONG[t.getDay()] + ' ' + gText(t)) + '</small></span>'
      + '<span class="sk-moon">' + moonSVG(78, m.p) + '</span></div>'
      + (arDate(t) ? '<div class="sk-ar" dir="rtl" lang="ar">' + esc(arDate(t)) + '</div>' : '')
      + '<div class="sk-foot"><span>' + esc(m.name) + ' · ' + m.lit + '% lit</span><span class="sk-link" role="button" tabindex="0" onclick="calMoon()">Follow the moon ›</span></div>'
      + '<div class="sk-sub">' + esc(nextMonthLine(t, h)) + '</div></section>';
    if(evNow.length) out += '<section class="cal-sec"><h2>Today</h2>' + evNow.map(function(e){ return eventRow(e, h, t); }).join('') + '</section>';
    var up = upcoming(6);
    out += '<section class="cal-sec"><h2>Ahead</h2>' + (up.length ? '<div class="cl-list">' + up.map(upRow).join('') + '</div>' : '<p class="cal-none">Nothing recorded in the coming year.</p>') + '</section>';
    return out;
  }
  function monthFirstFor(y, m){
    var t = today(), th = hijriOf(t), first = addDays(t, -(th.d - 1)), steps = (y * 12 + m) - (th.y * 12 + th.m);
    for(var i = 0; i < Math.abs(steps); i++){
      if(steps > 0) first = addDays(first, monthLen(first));
      else { var pv = addDays(first, -1); first = addDays(pv, -(hijriOf(pv).d - 1)); }
    }
    return first;
  }
  function yearBody(){
    var t = today(), th = hijriOf(t), y = st.vy, counts = {};
    events().forEach(function(e){ if(e.dt.h && ALL[e.kind]){ counts[e.dt.h.m] = counts[e.dt.h.m] || {}; counts[e.dt.h.m][e.kind] = (counts[e.dt.h.m][e.kind] || 0) + 1; } });
    var f = monthFirstFor(y, 1), cards = '';
    for(var m = 1; m <= 12; m++){
      var len = monthLen(f), last = addDays(f, len - 1), cur = (y === th.y && m === th.m), c = counts[m] || {}, dots = '';
      ['urs','birth','occasion','history'].forEach(function(kd){ for(var q = 0; q < Math.min(c[kd] || 0, 5); q++) dots += '<i class="k-' + kd + '"></i>'; });
      cards += '<button type="button" class="cal-ym' + (cur ? ' now' : '') + '" onclick="calGoMonth(' + y + ',' + m + ')"><span class="ym-n">' + m + '</span><b>' + esc(MONTHS[m - 1][0]) + '</b><span class="cal-ar">' + MONTHS[m - 1][1] + '</span>'
        + '<small>' + f.getDate() + ' ' + GMON[f.getMonth()] + ' – ' + last.getDate() + ' ' + GMON[last.getMonth()] + '</small><span class="ym-dots">' + dots + '</span></button>';
      f = addDays(last, 1);
    }
    return '<div class="cal-head"><button type="button" class="cal-nav" onclick="calYear(-1)" aria-label="Previous year">‹</button>'
      + '<div class="cal-title"><b>' + y + ' AH</b></div><button type="button" class="cal-nav" onclick="calYear(1)" aria-label="Next year">›</button></div>'
      + '<div class="cal-years">' + cards + '</div>';
  }
  function offsetBox(){
    return '<p class="cal-foot">Dates follow the Umm al-Qura calendar' + (OFFSET ? ' (adjusted ' + (OFFSET > 0 ? '+1' : '−1') + ' day)' : '') + '. <button type="button" class="cal-link" onclick="calOffOpen()">Adjust for local sighting</button></p>'
      + (st.offOpen ? '<div class="cal-off">' + [[-1,'A day earlier'],[0,'As calculated'],[1,'A day later']].map(function(x){
          return '<button type="button" class="' + (x[0] === OFFSET ? 'on' : '') + '" onclick="calOffset(' + x[0] + ')">' + x[1] + '</button>'; }).join('') + '</div>' : '');
  }
  function body(){
    var v = st.view === 'month' ? monthBody() : st.view === 'year' ? yearBody() : st.view === 'moon' ? moonBody() : todayBody();
    return '<div class="cal-top"><h1 class="cal-h1">Calendar</h1></div>' + tabs() + v + (st.view === 'moon' ? '' : offsetBox());
  }
  function render(){
    var root = document.getElementById('cal-root');
    if(root) root.innerHTML = body();
  }

  /* ---- hooks for app.js ---- */
  window.calendarPanel = function(){
    if(!st) init();
    return '<div class="cal" id="cal-root">' + body() + '</div>';
  };
  window.openCalendar = function(){ st = null; selectTab('calendar'); };
  function bannerHTML(){
    var t = today(), h = hijriOf(t), m = moonInfo(new Date()), evNow = eventsOn(h, t, ALL), up = upcoming(1)[0], line;
    if(evNow.length) line = '<span class="cb-k k-' + evNow[0].kind + '"></span>Today · ' + esc(evTitle(evNow[0])) + (evNow.length > 1 ? ' +' + (evNow.length - 1) : '');
    else if(up) line = 'Next · ' + esc(evTitle(up.e)) + ' · ' + inDays(up.n);
    else line = esc(nextMonthLine(t, h));
    return '<button type="button" class="cal-banner" onclick="openCalendar()" aria-label="Open the calendar. Today is ' + esc(hText(h) + ', ' + gText(t)) + '">'
      + '<span class="cb-row"><span class="sk-med"><b>' + h.d + '</b></span><span class="cb-m"><b>' + esc(MONTHS[h.m - 1][0]) + ' ' + h.y + '</b><small>' + esc(sdate(t)) + ' · ' + esc(m.name) + '</small></span>' + moonSVG(54, m.p) + '</span>'
      + (arDate(t) ? '<span class="cb-ar" dir="rtl" lang="ar">' + esc(arDate(t)) + '</span>' : '')
      + '<span class="cb-next"><span class="cb-t">' + line + '</span><span class="cb-c">›</span></span></button>';
  }
  window.calendarStripHTML = function(){
    try {
      var banner = bannerHTML();
      var t = today(), h = hijriOf(t), evNow = eventsOn(h, t, ALL), up = upcoming(1)[0], line;
      if(evNow.length) line = '<i class="k-' + evNow[0].kind + '"></i>Today · ' + esc(evTitle(evNow[0])) + (evNow.length > 1 ? ' +' + (evNow.length - 1) : '');
      else if(up) line = 'Next · ' + esc(evTitle(up.e)) + ' · ' + inDays(up.n);
      else line = esc(nextMonthLine(t, h));
      return banner + '<button type="button" class="cal-strip" onclick="openCalendar()" aria-label="Open the calendar. Today is ' + esc(hText(h) + ', ' + gText(t)) + '">'
        + '<span class="cs-d"><b>' + h.d + '</b> ' + esc(MONTHS[h.m - 1][0]) + ' ' + h.y + '</span><span class="cs-ev">' + line + '</span><span class="cs-c">›</span></button>';
    } catch(e){ return ''; }
  };
  window.calMarkHTML = function(){
    return '<button class="cal-mark" onclick="openCalendar()" aria-label="Calendar"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2"></rect><path d="M3.5 10h17M8 3.5v3M16 3.5v3"></path></svg></button>';
  };
  window.calNav = function(dir){
    if(dir > 0) setMonthFrom(addDays(st.first, st.len));
    else { var p = addDays(st.first, -1); setMonthFrom(addDays(p, -(hijriOf(p).d - 1))); }
    var t = today(), th = hijriOf(t);
    st.sel = (st.y === th.y && st.m === th.m) ? th.d - 1 : 0;
    render();
  };
  window.calToday = function(){ var t = today(), h = hijriOf(t); setMonthFrom(addDays(t, -(h.d - 1))); st.sel = h.d - 1; render(); };
  window.calView = function(v){
    moonStop();
    if(v === 'today'){ var t = today(), h = hijriOf(t); setMonthFrom(addDays(t, -(h.d - 1))); st.sel = h.d - 1; }
    if(v === 'year') st.vy = st.y;
    st.view = v; render();
  };
  window.calMoon = function(){ st.md = today(); st.view = 'moon'; render(); moonRefresh(); window.scrollTo(0, 0); };
  window.calMoonStep = function(n){ st.md = addDays(st.md, n); moonRefresh(); };
  window.calMoonPick = function(i){ var h = hijriOf(st.md); st.md = addDays(addDays(st.md, -(h.d - 1)), i); moonRefresh(); };
  window.calMoonPlay = function(){
    if(st.moonTimer){ moonStop(); moonRefresh(); return; }
    st.moonTimer = setInterval(function(){
      if(!document.getElementById('cal-moon')){ moonStop(); return; }
      var h = hijriOf(st.md), first = addDays(st.md, -(h.d - 1)), len = monthLen(first);
      st.md = h.d >= len ? first : addDays(st.md, 1);
      moonRefresh();
    }, 500);
    moonRefresh();
  };
  window.calYear = function(n){ st.vy += n; render(); };
  window.calGoMonth = function(y, m){
    var f = monthFirstFor(y, m), t = today(), th = hijriOf(t);
    setMonthFrom(f); st.sel = (y === th.y && m === th.m) ? th.d - 1 : 0; st.view = 'month'; render();
  };
  window.calOffOpen = function(){ st.offOpen = !st.offOpen; render(); };
  window.calOffset = function(n){
    OFFSET = n; try { localStorage.setItem(OFF_KEY, String(n)); } catch(e){}
    var t = today(), h = hijriOf(t); setMonthFrom(addDays(t, -(h.d - 1))); st.sel = h.d - 1; st.vy = h.y; st.offOpen = false; render();
  };
  window.calPick = function(i){ st.sel = i; render(); };
  window.calFilter = function(k){ st.filt[k] = !st.filt[k]; render(); };
  window.calOpen = function(i){
    var e = st.list[i];
    if(!e || !e.open) return;
    var fn = window[OPEN[e.open.kind]];
    if(typeof fn === 'function') fn(e.open.idx);
  };

  var CSS = '.cal-strip{display:flex;align-items:center;gap:.7rem;border:1px solid rgba(230,201,122,.55);color:#f4efdc;background:linear-gradient(160deg,#0f1f2e,#17314a 60%,#1d4a46);border-radius:999px;padding:.4rem .5rem .4rem 1rem;font-size:.82rem;line-height:1.25;box-shadow:0 0 0 3px rgba(230,201,122,.1),0 2px 8px rgba(0,0,0,.18);cursor:pointer;margin:.35rem auto 0;max-width:46rem}'
    + '.cs-d{flex:none;white-space:nowrap}.cs-d b{font-size:1.1rem;margin-right:.1rem}.cs-ev{flex:1;min-width:0;display:flex;align-items:center;gap:.4rem;color:#e6c97a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cs-c{flex:none;width:1.7rem;height:1.7rem;border-radius:50%;background:rgba(255,255,255,.14);display:flex;align-items:center;justify-content:center;font-size:1.15rem;color:#e6c97a}.cal-strip:hover .cs-c,.cal-strip:focus-visible .cs-c{background:rgba(255,255,255,.28)}'
    + '.cal-strip i{display:inline-block;width:.5rem;height:.5rem;border-radius:50%;flex:none;background:var(--k);box-shadow:0 0 0 1.5px rgba(255,255,255,.55)}'
    + '.k-urs{--k:#8a2b3d}.k-birth{--k:#2f7a4f}.k-occasion{--k:#a47a1f}.k-history{--k:#3a4f9a}'
    + 'html.dark .k-urs{--k:#e58a9b}html.dark .k-birth{--k:#6fcf97}html.dark .k-occasion{--k:#e0b252}html.dark .k-history{--k:#8fa3ec}'
    + '.cal{max-width:40rem;margin:0 auto;padding:.4rem .9rem 2rem;display:flex;flex-direction:column;gap:.9rem;color:var(--ink,#222)}'
    + '.cal-head{display:flex;align-items:center;justify-content:space-between;gap:.6rem}'
    + '.cal-title{text-align:center;display:flex;flex-direction:column;align-items:center;line-height:1.25}.cal-title b{font-size:1.15rem}.cal-title small{color:var(--ink-soft,#666);font-size:.8rem}'
    + '.cal-ar{font-family:"UthmanicHafs","Amiri",serif;font-size:1.25rem;color:var(--ar-color,var(--ink,#222))}'
    + '.cal-nav{width:2.6rem;height:2.6rem;border-radius:50%;border:1.5px solid var(--gold,#a47a1f);color:var(--gold,#a47a1f);font-size:1.4rem;line-height:1}'
    + '.cal-bar{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}'
    + '.cal-today{padding:.4rem .9rem;border-radius:999px;border:1.5px solid var(--gold,#a47a1f);color:var(--gold,#a47a1f);font-weight:700;font-size:.85rem}'
    + '.cal-chips{display:flex;gap:.4rem;flex-wrap:wrap}.cal-chip{padding:.35rem .7rem;border-radius:999px;border:1.5px solid var(--paper-edge,#ccc);font-size:.8rem;color:var(--ink-soft,#666)}'
    + '.cal-chip.on{border-color:var(--k);color:var(--ink,#222);box-shadow:inset 0 0 0 1px var(--k)}'
    + '.cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.25rem}'
    + '.cal-wd{text-align:center;font-size:.72rem;color:var(--ink-soft,#666);padding:.2rem 0}'
    + '.cal-day{position:relative;aspect-ratio:1/1.05;border:1px solid var(--paper-edge,#ddd);border-radius:10px;background:var(--card,#fff);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.05rem;color:var(--ink,#222);min-width:0}'
    + '.cal-day .h{font-size:1.05rem;font-weight:700;line-height:1}.cal-day .g{font-size:.62rem;color:var(--ink-soft,#666);line-height:1.1}'
    + '.cal-day.today{border-color:var(--gold,#a47a1f);box-shadow:inset 0 0 0 1.5px var(--gold,#a47a1f)}'
    + '.cal-day.sel{background:var(--paper-edge,#eee)}'
    + '.cal-day.has{background:color-mix(in srgb,var(--k) 20%,var(--card,#fff));border-color:var(--k)}.cal-day.has .h{color:var(--k)}'
    + '.cal-day.has.sel{background:color-mix(in srgb,var(--k) 38%,var(--card,#fff))}'
    + '.cal-sec{display:flex;flex-direction:column;gap:.5rem}.cal-sec h2{font-size:1rem;margin:.2rem 0 0;display:flex;flex-direction:column;line-height:1.3}.cal-sec h2 small{color:var(--ink-soft,#666);font-weight:400;font-size:.82rem}'
    + '.cal-none,.cal-foot{color:var(--ink-soft,#666);font-size:.85rem}'
    + '.cal-ev{display:flex;align-items:flex-start;gap:.7rem;width:100%;text-align:left;padding:.65rem .8rem;border:1px solid var(--paper-edge,#ddd);border-radius:10px;background:var(--card,#fff);color:var(--ink,#222);min-width:0}'
    + 'button.cal-ev:active{transform:scale(.99)}'
    + '.cal-pill{flex:none;font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;font-weight:700;color:#fff;background:var(--k);border-radius:6px;padding:.15rem .4rem;margin-top:.15rem}'
    + '.cal-ev-t{display:flex;flex-direction:column;min-width:0;flex:1;overflow-wrap:anywhere}.cal-ev-t small{color:var(--ink-soft,#666);font-size:.8rem}'
    + '.cal-ev-ar{font-family:"UthmanicHafs","Amiri",serif;font-size:1.15rem;color:var(--ar-color,var(--ink,#222))}.cal-ev .cal-chev{color:var(--gold,#a47a1f);font-size:1.2rem;align-self:center}'
    + '.cal-mrow{display:flex;gap:.6rem;align-items:flex-start}.cal-md{flex:none;width:3rem;text-align:center;font-weight:700;font-size:1.05rem;line-height:1.1;padding-top:.55rem}.cal-md small{display:block;font-weight:400;font-size:.62rem;color:var(--ink-soft,#666)}.cal-mrow .cal-ev{flex:1}'
    + '.cal-top{display:flex;align-items:baseline;justify-content:space-between}.cal-h1{margin:0;font-size:1.6rem}'
    + '.cal-seg{display:flex;background:var(--paper-edge,#eadfc6);border-radius:999px;padding:.2rem}.cal-seg button{flex:1;padding:.5rem;border-radius:999px;font-weight:600;font-size:.9rem;color:var(--ink-soft,#666)}.cal-seg button.on{background:var(--card,#fff);color:var(--ink,#222);box-shadow:0 1px 3px rgba(0,0,0,.15)}'
    + '.cal-hero{background:linear-gradient(135deg,var(--theme,#123528),#1E5540);color:var(--paper,#FAF5EA);border-radius:18px;padding:1.1rem 1.2rem;display:flex;flex-direction:column;gap:.7rem;box-shadow:0 4px 14px rgba(0,0,0,.18)}'
    + '.ch-top{display:flex;justify-content:space-between;align-items:center;gap:1rem}.ch-l small{opacity:.8;font-size:.82rem}.ch-big{display:flex;align-items:center;gap:.7rem;margin-top:.15rem}'
    + '.ch-n{font-size:3.4rem;font-weight:700;line-height:1;font-family:"Cormorant Garamond","Crimson Pro",Georgia,serif}.ch-m{display:flex;flex-direction:column;line-height:1.2}.ch-m b{font-size:1.2rem}.ch-m small{opacity:.8}'
    + '.ch-ar{font-family:"Noto Naskh Arabic","Geeza Pro","Segoe UI","Tahoma",system-ui,sans-serif;font-size:1.15rem;color:#e6c97a;text-align:right;padding-top:.6rem;border-top:1px solid rgba(255,255,255,.18)}'
    + '.ch-foot{display:flex;justify-content:space-between;gap:.6rem;font-size:.85rem;opacity:.92;flex-wrap:wrap}.ch-foot span:last-child{color:#e6c97a;font-weight:600}'
    + '.cal-uplist{background:var(--card,#fff);border:1px solid var(--paper-edge,#ddd);border-radius:14px;overflow:hidden}'
    + '.cal-up{display:flex;align-items:center;gap:.8rem;width:100%;text-align:left;padding:.7rem .8rem;color:var(--ink,#222);border-bottom:1px solid var(--paper-edge,#e6dcc2)}.cal-up:last-child{border-bottom:0}'
    + '.cal-chip-d{flex:none;width:2.8rem;height:2.8rem;border-radius:10px;background:color-mix(in srgb,var(--k) 16%,var(--card,#fff));color:var(--k);display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.05}.cal-chip-d b{font-size:1.1rem}.cal-chip-d small{font-size:.55rem;font-weight:700;letter-spacing:.04em}'
    + '.cal-years{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.55rem}.cal-ym{display:flex;flex-direction:column;align-items:flex-start;gap:.1rem;text-align:left;padding:.7rem .8rem;border:1px solid var(--paper-edge,#ddd);border-radius:12px;background:var(--card,#fff);color:var(--ink,#222);min-width:0}'
    + '.cal-ym.now{border-color:var(--gold,#a47a1f);box-shadow:inset 0 0 0 1.5px var(--gold,#a47a1f)}.cal-ym small{color:var(--ink-soft,#666);font-size:.75rem}.cal-ym em{font-style:normal;font-size:.75rem;font-weight:700;color:#8a2b3d}html.dark .cal-ym em{color:#e58a9b}'
    + '.cal-tabs{display:flex;border-bottom:1px solid var(--paper-edge,#ddd)}.cal-tabs button{flex:1;padding:.7rem .4rem;font-weight:600;font-size:.95rem;color:var(--ink-soft,#666);border-bottom:3px solid transparent;margin-bottom:-1px}.cal-tabs button.on{color:var(--ink,#222);border-bottom-color:var(--gold,#a47a1f)}'
    + '.cal-sky,.cal-banner{--sky:linear-gradient(160deg,#0f1f2e 0%,#17314a 55%,#1d4a46 100%);background:var(--sky);color:#f4efdc;border:1px solid rgba(230,201,122,.55);box-shadow:0 0 0 3px rgba(230,201,122,.12),0 6px 18px rgba(0,0,0,.22)}'
    + '.cal-sky{position:relative;border-radius:22px;padding:1.1rem 1.2rem;display:flex;flex-direction:column;gap:.7rem;background-image:radial-gradient(circle at 12% 24%,rgba(255,255,255,.7) 0 1px,transparent 1.6px),radial-gradient(circle at 62% 14%,rgba(255,255,255,.5) 0 1px,transparent 1.6px),radial-gradient(circle at 88% 70%,rgba(255,255,255,.45) 0 1px,transparent 1.6px),radial-gradient(circle at 30% 88%,rgba(255,255,255,.4) 0 1px,transparent 1.6px),var(--sky)}'
    + '.sk-top{display:flex;align-items:center;gap:.9rem}.sk-med{flex:none;width:4rem;height:4rem;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #e6c97a;box-shadow:inset 0 0 0 4px #17314a,inset 0 0 0 5px rgba(230,201,122,.5)}.sk-med b{font-size:1.9rem;font-weight:600;color:#fff6dc;font-family:"Cormorant Garamond","Crimson Pro",Georgia,serif;line-height:1}'
    + '.sk-txt{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.25}.sk-txt b{font-size:1.25rem;color:#e6c97a;font-family:"Cormorant Garamond","Crimson Pro",Georgia,serif}.sk-txt small{opacity:.8;font-size:.8rem}.sk-moon{flex:none;filter:drop-shadow(0 0 14px rgba(236,229,201,.35))}'
    + '.sk-ar{font-family:"Noto Naskh Arabic","Geeza Pro","Segoe UI","Tahoma",system-ui,sans-serif;font-size:1.1rem;color:#fff6dc;text-align:center;padding:.5rem 0;border-top:1px solid rgba(230,201,122,.3);border-bottom:1px solid rgba(230,201,122,.3)}'
    + '.sk-foot{display:flex;justify-content:space-between;gap:.6rem;font-size:.85rem}.sk-link{color:#e6c97a;font-weight:600;cursor:pointer}.sk-sub{font-size:.78rem;opacity:.75;margin-top:-.4rem}'
    + '.cl-list{position:relative;display:flex;flex-direction:column;padding-left:.2rem}.cl-list::before{content:"";position:absolute;left:.78rem;top:.9rem;bottom:.9rem;width:2px;background:linear-gradient(var(--gold,#a47a1f),rgba(164,122,31,.15))}'
    + '.cl-row{position:relative;display:flex;align-items:center;gap:.8rem;width:100%;text-align:left;padding:.65rem .3rem .65rem 0;color:var(--ink,#222)}.cl-dot{flex:none;width:1.1rem;height:1.1rem;border-radius:50%;background:var(--k);border:3px solid var(--bg,#faf5ea);box-shadow:0 0 0 1.5px var(--k);z-index:1;margin-left:.25rem}'
    + '.cal-years{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:.5rem!important}.cal-ym{align-items:center!important;text-align:center!important;padding:.6rem .3rem!important}.cal-ym b{font-size:.85rem}.cal-ym small{font-size:.62rem!important}.ym-n{width:1.5rem;height:1.5rem;border-radius:50%;border:1.5px solid var(--gold,#a47a1f);color:var(--gold,#a47a1f);font-size:.75rem;font-weight:700;display:flex;align-items:center;justify-content:center}.ym-dots{display:flex;gap:.15rem;min-height:.5rem;flex-wrap:wrap;justify-content:center}.ym-dots i{width:.45rem;height:.45rem;border-radius:50%;background:var(--k)}'
    + '.cm-sky{width:100%;border-radius:22px;border:1px solid rgba(230,201,122,.55);background:linear-gradient(170deg,#0b1722,#17314a 70%,#1d4a46);color:#f4efdc;padding:.8rem .8rem 1rem;display:flex;flex-direction:column;align-items:center;gap:.5rem}.cm-arch{position:relative;width:100%;max-width:26rem;aspect-ratio:320/200}.cm-arch>svg{position:absolute;inset:0;width:100%;height:100%}'
    + '.cm-mark{position:absolute;transform:translate(-50%,-50%);filter:drop-shadow(0 0 16px rgba(236,229,201,.45));pointer-events:none;transition:left .25s,top .25s}.cm-end{position:absolute;bottom:0;font-size:.7rem;opacity:.75}.cm-end.l{left:2%}.cm-end.r{right:2%}'
    + '.cm-sky .cm-date small{color:rgba(244,239,220,.8)}.cm-sky .cm-ctl button{background:rgba(255,255,255,.1);border:1px solid rgba(230,201,122,.5);color:#f4efdc}.cm-sky .cm-ctl button.pl{background:#e6c97a;color:#17314a;border-color:#e6c97a}'
    + '.cm-note{font-size:.78rem!important;margin:0}.cm-strip{display:flex;gap:.35rem;overflow-x:auto;width:100%;padding:.3rem .1rem .5rem;scroll-snap-type:x proximity}.cm-strip .cm-cell{flex:none;width:3.6rem;scroll-snap-align:center}'
    + '.ch-link{color:#e6c97a;font-weight:600;cursor:pointer}.ch-mo{font-size:.8rem;opacity:.85;margin-top:-.35rem}'
    + '.cm-back{align-self:flex-start;margin-bottom:-.4rem;font-size:.95rem;text-decoration:none}.cm-h{margin:.3rem 0 .2rem;font-size:1.3rem}'
    + '#cal-moon{display:flex;flex-direction:column;gap:.7rem;align-items:center;text-align:center}.cm-big{margin:.3rem 0}.cm-big .cal-moon{filter:drop-shadow(0 6px 18px rgba(0,0,0,.25))}'
    + '.cm-date{display:flex;flex-direction:column;gap:.15rem}.cm-date b{font-size:1.3rem}.cm-date small,.cm-speed{color:var(--ink-soft,#666);font-size:.85rem}'
    + '.cm-ctl{display:flex;gap:.6rem}.cm-ctl button{width:2.8rem;height:2.8rem;border-radius:50%;background:var(--card,#fff);border:1px solid var(--paper-edge,#ddd);font-size:1.2rem;color:var(--ink,#222)}'
    + '.cm-grid{display:none}'
    + '.cm-cell{display:flex;flex-direction:column;align-items:center;gap:.1rem;padding:.4rem .1rem;border-radius:12px;color:var(--ink,#222)}.cm-cell.sel{background:color-mix(in srgb,var(--gold,#a47a1f) 22%,var(--card,#fff))}.cm-cell b{font-size:.95rem}.cm-cell.key b{color:var(--gold,#a47a1f)}.cm-cell small{font-size:.62rem;color:var(--ink-soft,#666)}'
    + '.cm-cards{display:grid;grid-template-columns:1fr 1fr;gap:.7rem;width:100%}.cm-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:.15rem;padding:1rem .6rem;border:1px solid var(--paper-edge,#ddd);border-radius:14px;background:var(--card,#fff)}'
    + '.cm-card.now{border:2px solid var(--gold,#a47a1f)}.cm-tag{position:absolute;top:.5rem;left:.5rem;font-size:.6rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;background:color-mix(in srgb,var(--accent-green,#1E5540) 18%,var(--card,#fff));color:var(--accent-green,#1E5540);padding:.15rem .45rem;border-radius:999px}.cm-card b{font-size:1.05rem;margin-top:.3rem}.cm-card small{color:var(--ink-soft,#666);font-size:.8rem}'
    + '.cal-link{color:var(--accent-green,#1E5540);text-decoration:underline;font-size:inherit}.cal-off{display:flex;gap:.4rem}.cal-off button{flex:1;padding:.5rem .3rem;border-radius:10px;border:1.5px solid var(--paper-edge,#ccc);font-size:.8rem;color:var(--ink-soft,#666)}.cal-off button.on{border-color:var(--accent-green,#1E5540);color:var(--ink,#222);font-weight:700}'
    /* the home banner: a phone-width card; wide screens keep the slim line in the header row */
    + '.cal-banner{display:flex;flex-direction:column;gap:.75rem;width:calc(100% - 1.6rem);max-width:36rem;margin:1rem auto 0;padding:1.2rem 1.3rem;border-radius:22px;text-align:left}'
    + '.cb-row{display:flex;align-items:center;gap:.8rem}.cb-n{font-size:3.2rem;font-weight:700;line-height:1;font-family:"Cormorant Garamond","Crimson Pro",Georgia,serif}.cb-m{display:flex;flex-direction:column;line-height:1.2;flex:1;min-width:0}.cb-m b{font-size:1.12rem}.cb-m small{opacity:.8;font-size:.88rem}'
    + '.cb-ar{font-family:"Noto Naskh Arabic","Geeza Pro","Segoe UI","Tahoma",system-ui,sans-serif;font-size:1.05rem;color:#fff6dc;text-align:center;display:block;border-top:1px solid rgba(230,201,122,.3);padding-top:.6rem}'
    + '.cb-next{display:flex;align-items:center;justify-content:space-between;gap:.5rem;font-size:.98rem}.cb-t{display:flex;align-items:center;gap:.4rem;min-width:0;line-height:1.3}.cb-c{flex:none;width:2rem;height:2rem;border-radius:50%;background:rgba(255,255,255,.14);display:flex;align-items:center;justify-content:center;font-size:1.4rem;color:#e6c97a}'
    + '.cb-k{width:.5rem;height:.5rem;border-radius:50%;background:var(--k);flex:none;box-shadow:0 0 0 1.5px rgba(255,255,255,.55)}'
    + '@media (max-width:899px){.cal-strip{display:none}}@media (min-width:900px){.cal-banner{display:none}}'
    /* the header icon: same treatment as the bookmark beside it */
    + '.cal-mark{position:absolute;top:calc(env(safe-area-inset-top,0px) + .8rem);left:6.2rem;width:2.3rem;height:2.3rem;border-radius:50%;border:none;cursor:pointer;background:rgba(250,245,234,.14);color:var(--paper);display:flex;align-items:center;justify-content:center}'
    + '.cal-mark:active{background:rgba(250,245,234,.28)}.masthead.compact .cal-mark{position:static;top:auto;left:auto}'
    ;
  var sty = document.createElement('style'); sty.id = 'cal-css'; sty.textContent = CSS; document.head.appendChild(sty);
})();
