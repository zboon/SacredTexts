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
  /* The reader's choices, kept on this device: how months are started, and where they are. */
  var METHOD_KEY = 'cal-method', LOC_KEY = 'cal-loc', METHOD = 'uq', LOC = null;
  var METHODS = [
    { id:'uq', name:'Umm al-Qura (Saudi)', note:'A fixed published table. Works without a location.' },
    { id:'tr', name:'Turkey: Istanbul 2016 criteria', note:'A month starts if, anywhere on Earth before midnight UT, the moon is 8° from the sun and 5° high at sunset. Estimated here; Diyanet’s own published tables may differ by a day.' },
    { id:'mabims', name:'MABIMS (Indonesia, Malaysia, Singapore, Brunei)', note:'Moon at least 3° high and 6.4° from the sun at your sunset. Needs your location.', loc:true },
    { id:'conj', name:'New moon before local sunset', note:'A month starts the evening the new moon has already happened before your sunset. Needs your location.', loc:true },
    { id:'vis', name:'Crescent visibility at your location', note:'A month starts when the new crescent is likely to be seen from where you are (Odeh criterion, estimated). The closest to local sighting. Needs your location.', loc:true }
  ];
  try { var sm = localStorage.getItem(METHOD_KEY); if(METHODS.some(function(x){ return x.id === sm; })) METHOD = sm; } catch(e){}
  try { var sl = JSON.parse(localStorage.getItem(LOC_KEY) || 'null'); if(sl && isFinite(sl.lat) && isFinite(sl.lon)) LOC = sl; } catch(e){}
  if(METHOD !== 'uq' && METHOD !== 'tr' && !LOC) METHOD = 'uq';
  var CITIES = [['London',51.5074,-0.1278,'Europe/London'],['Birmingham',52.4862,-1.8904,'Europe/London'],['Manchester',53.4808,-2.2426,'Europe/London'],['Glasgow',55.8642,-4.2518,'Europe/London'],
    ['Leicester',52.6369,-1.1398,'Europe/London'],['Bradford',53.796,-1.7594,'Europe/London'],['Dublin',53.3498,-6.2603,'Europe/Dublin'],['Paris',48.8566,2.3522,'Europe/Paris'],['Berlin',52.52,13.405,'Europe/Berlin'],
    ['Amsterdam',52.3676,4.9041,'Europe/Amsterdam'],['Madrid',40.4168,-3.7038,'Europe/Madrid'],['Rome',41.9028,12.4964,'Europe/Rome'],['Sarajevo',43.8563,18.4131,'Europe/Sarajevo'],['Tirana',41.3275,19.8187,'Europe/Tirane'],
    ['Istanbul',41.0082,28.9784,'Europe/Istanbul'],['Ankara',39.9334,32.8597,'Europe/Istanbul'],['Konya',37.8746,32.4932,'Europe/Istanbul'],['Moscow',55.7558,37.6173,'Europe/Moscow'],['Kazan',55.7961,49.1089,'Europe/Moscow'],
    ['Makhachkala',42.9849,47.5047,'Europe/Moscow'],['Cairo',30.0444,31.2357,'Africa/Cairo'],['Casablanca',33.5731,-7.5898,'Africa/Casablanca'],['Lagos',6.5244,3.3792,'Africa/Lagos'],['Nairobi',-1.2921,36.8219,'Africa/Nairobi'],
    ['Johannesburg',-26.2041,28.0473,'Africa/Johannesburg'],['Cape Town',-33.9249,18.4241,'Africa/Johannesburg'],['Mecca',21.3891,39.8579,'Asia/Riyadh'],['Medina',24.5247,39.5692,'Asia/Riyadh'],['Riyadh',24.7136,46.6753,'Asia/Riyadh'],
    ['Jeddah',21.4858,39.1925,'Asia/Riyadh'],['Dubai',25.2048,55.2708,'Asia/Dubai'],['Doha',25.2854,51.531,'Asia/Qatar'],['Kuwait City',29.3759,47.9774,'Asia/Kuwait'],['Baghdad',33.3152,44.3661,'Asia/Baghdad'],
    ['Damascus',33.5138,36.2765,'Asia/Damascus'],['Beirut',33.8938,35.5018,'Asia/Beirut'],['Amman',31.9454,35.9284,'Asia/Amman'],['Jerusalem',31.7683,35.2137,'Asia/Jerusalem'],['Tehran',35.6892,51.389,'Asia/Tehran'],
    ['Tashkent',41.2995,69.2401,'Asia/Tashkent'],['Samarkand',39.6542,66.9597,'Asia/Samarkand'],['Bukhara',39.7747,64.4286,'Asia/Samarkand'],['Karachi',24.8607,67.0011,'Asia/Karachi'],['Lahore',31.5204,74.3587,'Asia/Karachi'],
    ['Islamabad',33.6844,73.0479,'Asia/Karachi'],['Delhi',28.6139,77.209,'Asia/Kolkata'],['Mumbai',19.076,72.8777,'Asia/Kolkata'],['Dhaka',23.8103,90.4125,'Asia/Dhaka'],['Colombo',6.9271,79.8612,'Asia/Colombo'],
    ['Jakarta',-6.2088,106.8456,'Asia/Jakarta'],['Kuala Lumpur',3.139,101.6869,'Asia/Kuala_Lumpur'],['Singapore',1.3521,103.8198,'Asia/Singapore'],['Bandar Seri Begawan',4.9031,114.9398,'Asia/Brunei'],
    ['Sydney',-33.8688,151.2093,'Australia/Sydney'],['Melbourne',-37.8136,144.9631,'Australia/Melbourne'],['Auckland',-36.8485,174.7633,'Pacific/Auckland'],['New York',40.7128,-74.006,'America/New_York'],
    ['Chicago',41.8781,-87.6298,'America/Chicago'],['Houston',29.7604,-95.3698,'America/Chicago'],['Los Angeles',34.0522,-118.2437,'America/Los_Angeles'],['Toronto',43.6532,-79.3832,'America/Toronto'],
    ['Mexico City',19.4326,-99.1332,'America/Mexico_City'],['São Paulo',-23.5505,-46.6333,'America/Sao_Paulo']];
  function methodName(id){ for(var i = 0; i < METHODS.length; i++) if(METHODS[i].id === id) return METHODS[i].name; return ''; }
  function hijriOf(date){
    var d = OFFSET ? addDays(date, OFFSET) : date;
    if(METHOD !== 'uq' && (METHOD === 'tr' || LOC)){
      var r = hijriBy(METHOD, LOC || {}, d.getFullYear(), d.getMonth() + 1, d.getDate());
      if(r) return r;
    }
    return rawHijri(d);
  }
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
    /* "The first <weekday> of the month" (Laylat al-Raghāʾib): a weekday (0 Sunday … 6 Saturday) with no day. */
    else if(src.hijri && +src.hijri.month >= 1 && +src.hijri.month <= 12 && src.hijri.weekday !== undefined && +src.hijri.weekday >= 0 && +src.hijri.weekday <= 6)
      h = { m:+src.hijri.month, d:0, wd:+src.hijri.weekday, y:null };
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
      out.push({ kind:e.kind, title:e.titleEnglish, ar:e.titleArabic || '', note:e.note || '', practices:e.practices || null, links:e.links || null, from:e.practicesFrom || '', dt:dt, open:null });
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
      return e.dt.h ? (e.dt.h.wd !== undefined ? (e.dt.h.m === h.m && h.d <= 7 && g.getDay() === e.dt.h.wd) : (e.dt.h.m === h.m && e.dt.h.d === h.d)) : (e.dt.g.m === g.getMonth() + 1 && e.dt.g.d === g.getDate());
    });
  }
  function ago(e, h, g){
    var n = e.dt.h && e.dt.h.y ? h.y - e.dt.h.y : (!e.dt.h && e.dt.g.y ? g.getFullYear() - e.dt.g.y : null);
    return (n && n > 0) ? n + (n === 1 ? ' year' : ' years') : '';
  }
  function eventDate(e){
    var parts = [];
    if(e.dt.h && e.dt.h.wd !== undefined) parts.push('First ' + ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][e.dt.h.wd] + ' of ' + MONTHS[e.dt.h.m - 1][0]);
    else if(e.dt.h) parts.push(e.dt.h.d + ' ' + MONTHS[e.dt.h.m - 1][0] + (e.dt.h.y ? ' ' + e.dt.h.y + ' AH' : ''));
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
  /* The Islamic day begins at sunset. With a location set, once the sun has set there the "Islamic today"
     is the next civil day; without one it is the plain date. The Gregorian labels keep using today(). */
  function itoday(){
    var t = today();
    try {
      if(LOC && typeof LOC.lat === 'number'){
        var p = {}, now = new Date();
        new Intl.DateTimeFormat('en-CA', { timeZone:LOC.tz || undefined, year:'numeric', month:'numeric', day:'numeric' }).formatToParts(now).forEach(function(x){ p[x.type] = +x.value; });
        var ss = sunsetJD(p.year, p.month, p.day, LOC.lat, LOC.lon);
        if(ss && now.getTime() / 86400000 + 2440587.5 >= ss) return addDays(noon(p.year, p.month - 1, p.day), 1);
        return noon(p.year, p.month - 1, p.day);
      }
    } catch(e){}
    return t;
  }
  function afterSunset(){ var a = today(), b = itoday(); return !sameDay(a, b) && !!LOC; }
  function init(){
    var t = itoday(), h = hijriOf(t);
    st = { filt:{ urs:true, birth:true, occasion:true, history:true }, sel:h.d - 1, list:[], view:'today', vy:h.y, setOpen:false, cityQ:'', cityList:[], locMsg:'', md:null, moonTimer:null };
    setMonthFrom(addDays(t, -(h.d - 1)));
  }

  /* ---- views ---- */
  /* The tile takes the colour of its most important date (urs, then birth, occasion, history), the same colours as the filter chips. */
  function mainKind(list){
    var order = ['urs','birth','occasion','history'];
    for(var i = 0; i < order.length; i++) for(var j = 0; j < list.length; j++) if(list[j].kind === order[i]) return order[i];
    return list[0].kind;
  }
  /* What is done on a holy day or night, as a fold-out under its row: a list of "when" headings, each with its steps. */
  var SRC_CREDIT = 'Source: naqshbandi.org';
  /* A dua or prayer opens as text in the app's own styling. Each is its own small file in content/duas/, fetched only
     when tapped (and then kept by the service worker for offline), so nothing here weighs on startup. */
  function duaBlocks(d){
    return (d.blocks || []).map(function(b){
      if(b.h) return '<h3>' + esc(b.h) + '</h3>';
      if(b.p) return '<p>' + esc(b.p) + '</p>';
      if(b.list) return '<ul>' + b.list.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
      return '<div class="cd-dua">' + (b.ar ? '<p class="cd-ar" dir="rtl" lang="ar">' + esc(b.ar) + '</p>' : '') + (b.tr ? '<p class="cd-tr">' + esc(b.tr) + '</p>' : '') + (b.en ? '<p class="cd-en">' + esc(b.en) + '</p>' : '') + '</div>';
    }).join('');
  }
  window.calDua = function(slug, label){
    if(document.getElementById('cal-dua') || !/^[a-z0-9-]+$/.test(slug)) return;
    var o = document.createElement('div'); o.id = 'cal-dua'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', label || 'Duʿāʾ');
    o.innerHTML = '<div class="cd-bar"><b>' + esc(label || '') + '</b><button type="button" onclick="calDuaClose()" aria-label="Close">×</button></div><div class="cd-body"><p class="cd-wait">Loading…</p></div>';
    document.body.appendChild(o); document.body.classList.add('cd-lock');
    try { history.pushState({ dua:1 }, ''); } catch(e){}
    var body = o.querySelector('.cd-body'), btn = o.querySelector('button'); if(btn) btn.focus();
    fetch('content/duas/' + slug + '.json').then(function(r){ if(!r.ok) throw 0; return r.json(); }).then(function(d){
      var t = o.querySelector('.cd-bar b'); if(t) t.textContent = d.titleEnglish || label || '';
      body.innerHTML = '<div class="cd-page">' + duaBlocks(d) + '<p class="cd-credit">' + SRC_CREDIT + '</p></div>';
    }).catch(function(){
      body.innerHTML = '<p class="cd-err">This text is not saved on your device yet. Connect once and open it to keep it for offline.</p><p class="cd-credit">' + SRC_CREDIT + '</p>';
    });
  };
  window.calDuaIsOpen = function(){ return !!document.getElementById('cal-dua'); };
  window.calDuaClose = function(fromPop){
    var o = document.getElementById('cal-dua'); if(!o) return;
    o.remove(); document.body.classList.remove('cd-lock');
    if(fromPop !== true){ try { if(history.state && history.state.dua) history.back(); } catch(e){} }
  };
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && document.getElementById('cal-dua')) window.calDuaClose(); });
  /* The practices for the holy days and nights (and the dua texts they link to) are written and kept in content/calendar/ and
     content/duas/, but hidden for now (owner's call). Set this to true and every "Practices" fold-out comes back. */
  var SHOW_PRACTICES = false;
  function practicesHTML(e){
    if(!SHOW_PRACTICES || !e.practices || !e.practices.length) return '';
    return '<details class="cal-prac k-' + e.kind + '"><summary>Practices</summary>' + e.practices.map(function(p){
      return '<h4>' + esc(p.when) + '</h4><ul>' + (p.do || []).map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    }).join('') + (e.links && e.links.length ? '<h4>Full texts</h4><ul class="cal-prac-links">' + e.links.map(function(l){
      if(l.dua) return '<li><button type="button" class="cal-prac-open" onclick="calDua(\'' + esc(l.dua) + '\', this.dataset.t)" data-t="' + esc(l.label) + '">' + esc(l.label) + ' ›</button></li>';
      return '<li><a href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + ' ↗</a></li>';
    }).join('') + '</ul>' : '') + (e.from ? '<p class="cal-prac-from">' + esc(e.from) + '</p>' : '') + '</details>';
  }
  function eventRow(e, h, g, key){
    var a = ago(e, h, g);
    var inner = '<span class="cal-pill k-' + e.kind + '">' + KINDS[e.kind] + '</span>'
      + '<span class="cal-ev-t"><b>' + esc(e.title) + '</b>' + (e.ar ? '<span class="cal-ev-ar">' + esc(e.ar) + '</span>' : '')
      + '<small>' + esc(eventDate(e)) + (a ? ' · ' + a + ' ago' : '') + '</small>'
      + (e.note ? '<small>' + esc(e.note) + '</small>' : '') + '</span>' + (e.open ? '<span class="cal-chev">›</span>' : '');
    if(!e.open) return '<div class="cal-ev-w"><div class="cal-ev">' + inner + '</div>' + practicesHTML(e) + '</div>';
    st.list.push(e);
    return '<button type="button" class="cal-ev" onclick="calOpen(' + (st.list.length - 1) + ')">' + inner + '</button>';
  }
  function monthBody(){
    st.list = [];
    var t = itoday(), th = hijriOf(t);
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
  /* ASTRO-START
     Sun and moon positions, rise and set times, and new moons, after Meeus, "Astronomical Algorithms"
     (ch. 12-13, 25, 47-49), trimmed to the terms that matter here. Good to a few minutes for times and a
     few hundredths of a degree for positions. Nothing here needs a network. */
  var LUN_L = [[0,0,1,0,6288774],[2,0,-1,0,1274027],[2,0,0,0,658314],[0,0,2,0,213618],[0,1,0,0,-185116],[0,0,0,2,-114332],[2,0,-2,0,58793],[2,-1,-1,0,57066],
    [2,0,1,0,53322],[2,-1,0,0,45758],[0,1,-1,0,-40923],[1,0,0,0,-34720],[0,1,1,0,-30383],[2,0,0,-2,15327],[0,0,1,2,-12528],[0,0,1,-2,10980],[4,0,-1,0,10675],
    [0,0,3,0,10034],[4,0,-2,0,8548],[2,1,-1,0,-7888],[2,1,0,0,-6766],[1,0,-1,0,-5163],[1,1,0,0,4987],[2,-1,1,0,4036],[2,0,2,0,3994],[4,0,0,0,3861],[2,0,-3,0,3665],
    [0,1,-2,0,-2689],[2,0,-1,2,-2602],[2,-1,-2,0,2390],[1,0,1,0,-2348],[2,-2,0,0,2236],[0,1,2,0,-2120],[0,2,0,0,-2069],[2,-2,-1,0,2048],[2,0,1,-2,-1773],
    [2,0,0,2,-1595],[4,-1,-1,0,1215],[0,0,2,2,-1110],[3,0,-1,0,-892],[2,1,1,0,-810],[4,-1,-2,0,759],[0,2,-1,0,-713],[2,2,-1,0,-700],[2,1,-2,0,691],[2,-1,0,-2,596],
    [4,0,1,0,549],[0,0,4,0,537],[4,-1,0,0,520],[1,0,-2,0,-487],[2,1,0,-2,-399],[0,0,2,-2,-381],[1,1,1,0,351],[3,0,-2,0,-340],[4,0,-3,0,330],[2,-1,2,0,327],
    [0,2,1,0,-323],[1,1,-1,0,299],[2,0,3,0,294]];
  var LUN_B = [[0,0,0,1,5128122],[0,0,1,1,280602],[0,0,1,-1,277693],[2,0,0,-1,173237],[2,0,-1,1,55413],[2,0,-1,-1,46271],[2,0,0,1,32573],[0,0,2,1,17198],
    [2,0,1,-1,9266],[0,0,2,-1,8822],[2,-1,0,-1,8216],[2,0,-2,-1,4324],[2,0,1,1,4200],[2,1,0,-1,-3359],[2,-1,-1,1,2463],[2,-1,0,1,2211],[2,-1,-1,-1,2065],
    [0,1,-1,-1,-1870],[4,0,-1,-1,1828],[0,1,0,1,-1794],[0,0,0,3,-1749],[0,1,-1,1,-1565],[1,0,0,1,-1491],[0,1,1,1,-1475],[0,1,1,-1,-1410],[0,1,0,-1,-1344],
    [1,0,0,-1,-1335],[0,0,3,1,1107],[4,0,0,-1,1021],[4,0,-1,1,833]];
  var LUN_R = [[0,0,1,0,-20905355],[2,0,-1,0,-3699111],[2,0,0,0,-2955968],[0,0,2,0,-569925],[0,1,0,0,48888],[0,0,0,2,-3149],[2,0,-2,0,246158],[2,-1,-1,0,-152138],
    [2,0,1,0,-170733],[2,-1,0,0,-204586],[0,1,-1,0,-129620],[1,0,0,0,108743],[0,1,1,0,104755],[2,0,0,-2,10321],[0,0,1,-2,79661],[4,0,-1,0,-34782],[0,0,3,0,-23210],
    [4,0,-2,0,-21636],[2,1,-1,0,24208],[2,1,0,0,30824],[1,0,-1,0,-8379],[1,1,0,0,-16675],[2,-1,1,0,-12831],[2,0,2,0,-10445],[4,0,0,0,-11650],[2,0,-3,0,14403]];
  function rad(x){ return x * Math.PI / 180; }
  function deg(x){ return x * 180 / Math.PI; }
  function norm360(x){ return ((x % 360) + 360) % 360; }
  function moonPos(jd){
    var T = (jd + 69 / 86400 - 2451545) / 36525, T2 = T * T;
    var Lm = 218.3164477 + 481267.88123421 * T - 0.0015786 * T2, D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T2,
        M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T2, Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T2,
        F = 93.2720950 + 483202.0175233 * T - 0.0036539 * T2, E = 1 - 0.002516 * T - 0.0000074 * T2,
        A1 = 119.75 + 131.849 * T, A2 = 53.09 + 479264.290 * T, A3 = 313.45 + 481266.484 * T;
    function sum(tab, fn){
      var s = 0;
      for(var i = 0; i < tab.length; i++){
        var t = tab[i], ef = Math.abs(t[1]) === 1 ? E : (Math.abs(t[1]) === 2 ? E * E : 1);
        s += t[4] * ef * fn(rad(t[0] * D + t[1] * M + t[2] * Mp + t[3] * F));
      }
      return s;
    }
    var sl = sum(LUN_L, Math.sin) + 3958 * Math.sin(rad(A1)) + 1962 * Math.sin(rad(Lm - F)) + 318 * Math.sin(rad(A2));
    var sb = sum(LUN_B, Math.sin) - 2235 * Math.sin(rad(Lm)) + 382 * Math.sin(rad(A3)) + 175 * Math.sin(rad(A1 - F)) + 175 * Math.sin(rad(A1 + F)) + 127 * Math.sin(rad(Lm - Mp)) - 115 * Math.sin(rad(Lm + Mp));
    var sr = sum(LUN_R, Math.cos);
    var inc = 180 - D - 6.289 * Math.sin(rad(Mp)) + 2.100 * Math.sin(rad(M)) - 1.274 * Math.sin(rad(2 * D - Mp)) - 0.658 * Math.sin(rad(2 * D)) - 0.214 * Math.sin(rad(2 * Mp)) - 0.110 * Math.sin(rad(D));
    var om = 125.04 - 1934.136 * T;
    return { lon: norm360(Lm + sl / 1e6 - 0.00478 * Math.sin(rad(om))), lat: sb / 1e6, dist: 385000.56 + sr / 1000, T: T, lit: (1 + Math.cos(rad(inc))) / 2, D: D, om: om };
  }
  function sunPos(jd){
    var T = (jd + 69 / 86400 - 2451545) / 36525, L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T, M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
    var C = (1.914602 - 0.004817 * T) * Math.sin(rad(M)) + (0.019993 - 0.000101 * T) * Math.sin(rad(2 * M)) + 0.000289 * Math.sin(rad(3 * M));
    var om = 125.04 - 1934.136 * T;
    return { lon: norm360(L0 + C - 0.00569 - 0.00478 * Math.sin(rad(om))), T: T, om: om };
  }
  function eclToEq(lon, lat, T, om){
    var eps = rad(23.439291 - 0.0130042 * T + 0.00256 * Math.cos(rad(om))), l = rad(lon), b = rad(lat);
    return { ra: norm360(deg(Math.atan2(Math.sin(l) * Math.cos(eps) - Math.tan(b) * Math.sin(eps), Math.cos(l)))),
             dec: deg(Math.asin(Math.sin(b) * Math.cos(eps) + Math.cos(b) * Math.sin(eps) * Math.sin(l))) };
  }
  function lstDeg(jd, lonE){
    var T = (jd - 2451545) / 36525;
    return norm360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T - T * T * T / 38710000 + lonE);
  }
  function altOf(ra, dec, lst, lat){
    var H = rad(lst - ra);
    return deg(Math.asin(Math.sin(rad(lat)) * Math.sin(rad(dec)) + Math.cos(rad(lat)) * Math.cos(rad(dec)) * Math.cos(H)));
  }
  /* Sun and moon as seen from a place at a moment (lat north, lon east, degrees). */
  function skyAt(jd, lat, lon){
    var mp = moonPos(jd), sp = sunPos(jd), me = eclToEq(mp.lon, mp.lat, mp.T, mp.om), se = eclToEq(sp.lon, 0, sp.T, sp.om), lst = lstDeg(jd, lon);
    var par = deg(Math.asin(6378.14 / mp.dist)), mAlt = altOf(me.ra, me.dec, lst, lat), sAlt = altOf(se.ra, se.dec, lst, lat);
    var cosE = Math.sin(rad(se.dec)) * Math.sin(rad(me.dec)) + Math.cos(rad(se.dec)) * Math.cos(rad(me.dec)) * Math.cos(rad(se.ra - me.ra));
    return { moonAlt: mAlt, moonAltTopo: mAlt - par * Math.cos(rad(mAlt)), sunAlt: sAlt, par: par, elong: deg(Math.acos(Math.max(-1, Math.min(1, cosE)))), lit: mp.lit, moon: me, sun: se };
  }
  /* The moments in a day (a JD at its local midnight-ish start) when an altitude crosses a level. */
  function crossings(fn, t0, hours){
    var out = [], step = 10 / 1440, n = Math.ceil(hours * 6), prev = fn(t0);
    for(var i = 1; i <= n; i++){
      var t1 = t0 + i * step, cur = fn(t1);
      if((prev < 0) !== (cur < 0)){
        var a = t1 - step, b = t1;
        for(var k = 0; k < 22; k++){ var m = (a + b) / 2; if((fn(m) < 0) === (prev < 0)) a = m; else b = m; }
        out.push({ t: (a + b) / 2, rising: cur >= 0 });
      }
      prev = cur;
    }
    return out;
  }
  function dayStartJD(y, m, d, lon){ return Date.UTC(y, m - 1, d) / 86400000 + 2440587.5 - lon / 360; } /* about local midnight */
  function sunAltAt(jd, lat, lon){ var sp = sunPos(jd), se = eclToEq(sp.lon, 0, sp.T, sp.om); return altOf(se.ra, se.dec, lstDeg(jd, lon), lat); }
  function sunEvents(y, m, d, lat, lon){
    var t0 = dayStartJD(y, m, d, lon), ev = crossings(function(t){ return sunAltAt(t, lat, lon) + 0.8333; }, t0, 24), r = {};
    ev.forEach(function(e){ if(e.rising){ if(!r.rise) r.rise = e.t; } else if(!r.set) r.set = e.t; });
    return r;
  }
  function moonEvents(y, m, d, lat, lon){
    var t0 = dayStartJD(y, m, d, lon), ev = crossings(function(t){ var s = skyAt(t, lat, lon); return s.moonAlt - (0.7275 * s.par - 0.5667); }, t0, 24), r = {};
    ev.forEach(function(e){ if(e.rising){ if(!r.rise) r.rise = e.t; } else if(!r.set) r.set = e.t; });
    return r;
  }
  /* Meeus ch. 49: the instant of the new moon number k (k = 0 is January 2000), in JD (UT). */
  function newMoonJD(k){
    var T = k / 1236.85, E = 1 - 0.002516 * T - 0.0000074 * T * T;
    var JDE = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T * T * T + 0.00000000073 * T * T * T * T;
    var M = 2.5534 + 29.10535670 * k - 0.0000014 * T * T - 0.00000011 * T * T * T, Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T * T * T - 0.000000058 * T * T * T * T,
        F = 160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T * T * T + 0.000000011 * T * T * T * T, O = 124.7746 - 1.56375588 * k + 0.0020672 * T * T + 0.00000215 * T * T * T;
    function s(x){ return Math.sin(rad(x)); }
    var c = -0.40720 * s(Mp) + 0.17241 * E * s(M) + 0.01608 * s(2 * Mp) + 0.01039 * s(2 * F) + 0.00739 * E * s(Mp - M) - 0.00514 * E * s(Mp + M) + 0.00208 * E * E * s(2 * M)
      - 0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M) - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F)
      - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(O) - 0.00007 * s(Mp + 2 * M) + 0.00004 * s(2 * Mp - 2 * F) + 0.00004 * s(3 * M) + 0.00003 * s(Mp + M - 2 * F)
      + 0.00003 * s(2 * Mp + 2 * F) - 0.00003 * s(Mp + M + 2 * F) + 0.00003 * s(Mp - M + 2 * F) - 0.00002 * s(Mp - M - 2 * F) - 0.00002 * s(3 * Mp + M) + 0.00002 * s(4 * Mp);
    var A = [299.77 + 0.107408 * k - 0.009173 * T * T, 251.88 + 0.016321 * k, 251.83 + 26.651886 * k, 349.42 + 36.412478 * k, 84.66 + 18.206239 * k, 141.74 + 53.303771 * k, 207.14 + 2.453732 * k,
      154.84 + 7.306860 * k, 34.52 + 27.261239 * k, 207.19 + 0.121824 * k, 291.34 + 1.844379 * k, 161.72 + 24.198154 * k, 239.56 + 25.513099 * k, 331.55 + 3.592518 * k];
    var co = [0.000325, 0.000165, 0.000164, 0.000126, 0.00011, 0.000062, 0.00006, 0.000056, 0.000047, 0.000042, 0.00004, 0.000037, 0.000035, 0.000023], add = 0;
    for(var i = 0; i < 14; i++) add += co[i] * s(A[i]);
    return JDE + c + add - 69 / 86400;
  }
  
  /* ---- Hijri months by method ----
     Each new moon starts one Hijri month; the method decides which evening the month is declared on
     (the day after that evening is the 1st). Month numbers are tied to the new moon of June 2026
     (Muharram 1448), so every method uses the same numbering and differs only by a day. */
  var K_REF = 327, HIJRI_BASE = 1448 * 12;
  function dayNumOf(y, m, d){ return Math.floor(Date.UTC(y, m - 1, d) / 86400000); }
  function ymdOfDay(dn){ var t = new Date(dn * 86400000); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; }
  function civilDayOfJD(jd, tz){
    var t = new Date((jd - 2440587.5) * 86400000);
    try {
      var o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(t).forEach(function(p){ if(p.type !== 'literal') o[p.type] = parseInt(p.value, 10); });
      return dayNumOf(o.year, o.month, o.day);
    } catch(e){ return dayNumOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
  }
  function sunsetJD(y, m, d, lat, lon){
    var a = dayStartJD(y, m, d, lon) + 0.5, b = a + 0.5;            /* local noon to local midnight */
    if(sunAltAt(a, lat, lon) + 0.8333 < 0 || sunAltAt(b, lat, lon) + 0.8333 > 0) return null;   /* polar day or night */
    for(var i = 0; i < 24; i++){ var mid = (a + b) / 2; if(sunAltAt(mid, lat, lon) + 0.8333 > 0) a = mid; else b = mid; }
    return (a + b) / 2;
  }
  /* Crescent seen from a place at a moment (usually its sunset). */
  function crescentAt(jd, lat, lon){
    var s = skyAt(jd, lat, lon), arcv = s.moonAltTopo - s.sunAlt, sd = 0.27245 * s.par * 60, w = sd * (1 - Math.cos(rad(s.elong)));
    var v = arcv - (-0.1018 * w * w * w + 0.7319 * w * w - 6.3226 * w + 7.1651);
    return { alt: s.moonAltTopo, elong: s.elong, arcv: arcv, width: w, v: v, zone: v >= 5.65 ? 'A' : v >= 2 ? 'B' : v >= -0.96 ? 'C' : 'D' };
  }
  function metCriterion(method, y, m, d, loc, conj){
    if(method === 'tr'){                               /* Istanbul 2016: anywhere on Earth before 24:00 UT */
      var endUT = dayNumOf(y, m, d) + 1 + 2440587.5;
      for(var lat = -60; lat <= 60; lat += 15) for(var lon = -165; lon <= 15; lon += 15){
        var ss = sunsetJD(y, m, d, lat, lon);
        if(!ss || ss > endUT || ss < conj) continue;
        var c = skyAt(ss, lat, lon);
        if(c.elong >= 8 && c.moonAltTopo >= 5) return true;
      }
      return false;
    }
    var ssl = sunsetJD(y, m, d, loc.lat, loc.lon);
    if(!ssl || ssl < conj) return false;
    if(method === 'conj') return true;
    var cr = crescentAt(ssl, loc.lat, loc.lon);
    if(method === 'mabims') return cr.alt >= 3 && cr.elong >= 6.4;
    return cr.v >= 2;                                  /* 'vis': Odeh zone B or better */
  }
  var STARTS = {};
  function rawStart(method, loc, k){
    var conj = newMoonJD(k), dn0 = method === 'tr' ? Math.floor(conj - 2440587.5) : civilDayOfJD(conj, loc.tz || 'UTC');
    for(var i = 0; i < 4; i++){ var ymd = ymdOfDay(dn0 + i); if(metCriterion(method, ymd[0], ymd[1], ymd[2], loc, conj)) return dn0 + i + 1; }
    return dn0 + 3;
  }
  /* A month is 29 or 30 days whatever the local sky did, so each start is kept within that of its neighbour,
     chaining outward from the reference month. */
  function monthStart(method, loc, k){
    var base = method + '|' + (method === 'tr' ? '' : loc.lat.toFixed(2) + ',' + loc.lon.toFixed(2)) + '|';
    if(STARTS[base + k] !== undefined) return STARTS[base + k];
    if(STARTS[base + K_REF] === undefined) STARTS[base + K_REF] = rawStart(method, loc, K_REF);
    var j, v;
    if(k > K_REF){ for(j = K_REF + 1; j <= k; j++){ if(STARTS[base + j] !== undefined) continue; var p; v = rawStart(method, loc, j); p = STARTS[base + (j - 1)]; STARTS[base + j] = Math.max(p + 29, Math.min(p + 30, v)); } }
    else { for(j = K_REF - 1; j >= k; j--){ if(STARTS[base + j] !== undefined) continue; v = rawStart(method, loc, j); var q = STARTS[base + (j + 1)]; STARTS[base + j] = Math.max(q - 30, Math.min(q - 29, v)); } }
    return STARTS[base + k];
  }
  /* The Hijri date of a calendar day (y, m, d) by method: {y, m, d}. */
  function hijriBy(method, loc, y, m, d){
    var dn = dayNumOf(y, m, d), jd = dn + 0.5 + 2440587.5, k = Math.floor((jd - 2451550.09766) / 29.530588861);
    for(var kk = k + 1; kk >= k - 2; kk--){
      var st = monthStart(method, loc, kk);
      if(st <= dn){ var idx = HIJRI_BASE + (kk - K_REF); return { y: Math.floor(idx / 12), m: idx % 12 + 1, d: dn - st + 1 }; }
    }
    return null;
  }
  function phaseName(e){
    return (e < 6.5 || e > 353.5) ? 'New moon' : e < 84 ? 'Waxing crescent' : e < 96 ? 'First quarter' : e < 174 ? 'Waxing gibbous'
      : e < 186 ? 'Full moon' : e < 264 ? 'Waning gibbous' : e < 276 ? 'Last quarter' : 'Waning crescent';
  }
  function moonInfo(date){
    var jd = date.getTime() / 86400000 + 2440587.5, mp = moonPos(jd), sp = sunPos(jd), e = norm360(mp.lon - sp.lon);
    return { p:e / 360, lit:Math.round(mp.lit * 100), name:phaseName(e) };
  }
  /* ASTRO-END */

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
  function arDigits(n){ return String(n).replace(/\d/g, function(c){ return '٠١٢٣٤٥٦٧٨٩'[+c]; }); }
  function arDate(date){
    try {
      var h = hijriOf(date), wd = new Intl.DateTimeFormat('ar', { weekday:'long' }).format(date);
      return wd + '، ' + arDigits(h.d) + ' ' + MONTHS[h.m - 1][1] + ' ' + arDigits(h.y) + ' هـ';
    } catch(e){ return ''; }
  }
  function sdate(g){ return WD_LONG[g.getDay()] + ' ' + g.getDate() + ' ' + GMON[g.getMonth()]; }
  function inDays(n){ return n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'; }
  function evTitle(e){ return (e.kind === 'urs' ? 'Urs of ' : '') + e.title; }
  var ALL = { urs:true, birth:true, occasion:true, history:true };
  /* The next dates after today, soonest first (scans up to a year and a bit ahead). */
  function upcoming(limit){
    var t = itoday(), out = [];
    for(var i = 1; i <= 400 && out.length < limit; i++){
      var g = addDays(t, i), h = hijriOf(g);
      var evs = eventsOn(h, g, ALL);
      /* The first of every Islamic month is always listed, not only the ones with an occasion of their own. */
      if(h.d === 1 && !evs.some(function(e){ return e.dt.h && e.dt.h.d === 1; }))
        evs = evs.concat([{ kind:'occasion', title:'First of ' + MONTHS[h.m - 1][0], ar:MONTHS[h.m - 1][1], dt:{ h:{ m:h.m, d:1 } } }]);
      evs.forEach(function(e){ if(out.length < limit) out.push({ e:e, g:g, h:h, n:i }); });
    }
    return out;
  }
  function nextMonthLine(t, h){
    var first = addDays(t, -(h.d - 1)), left = monthLen(first) - h.d + 1;
    return MONTHS[h.m % 12][0] + ' ' + inDays(left);
  }

  /* ---- the moon screen: one big moon for the chosen day ---- */
  function evening(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 18); }
  function sameDay(a, b){ return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function moonHTML(){
    var d = st.md, h = hijriOf(d), m = moonInfo(evening(d)), isToday = sameDay(d, today());
    return '<h2 class="cm-h">Follow the moon</h2>'
      + '<div class="cm-sky"><span class="cm-big">' + moonSVG(230, m.p, 'big') + '</span>'
      + '<div class="cm-date"><b>' + h.d + ' ' + esc(MONTHS[h.m - 1][0]) + ' ' + h.y + '</b><small>' + esc(sdate(d)) + ' · ' + esc(m.name) + ' · ' + m.lit + '% lit</small></div>'
      + '<div class="cm-ctl"><button type="button" onclick="calMoonStep(-1)" aria-label="The day before">‹</button><button type="button" onclick="calMoonStep(1)" aria-label="The next day">›</button></div>'
      + '<small class="cm-hint">Swipe left or right to change the day</small>'
      + (isToday ? '' : '<button type="button" class="cal-link cm-reset" onclick="calMoon()">Back to today</button>') + '</div>'
      + placeHTML(d)
      + '<p class="cal-none cm-note">The moon is shown as at about 6 pm. The Islamic month itself begins with the sighting of the new crescent, which can differ from the astronomical new moon.</p>';
  }
  function tfmt(jd){
    if(!jd) return '–';
    try { return new Intl.DateTimeFormat([], { hour:'numeric', minute:'2-digit', timeZone: LOC.tz || undefined }).format(new Date((jd - 2440587.5) * 86400000)); } catch(e){ return '–'; }
  }
  var ZONE = { A:'Easy to see with the naked eye if the sky is clear.', B:'May be seen with the naked eye in good conditions.', C:'Only with binoculars or a telescope.', D:'Not visible.' };
  function placeHTML(d){
    if(!LOC) return '<div class="cm-place"><p class="cal-none">Set your location to see moonrise, moonset, sunset and tonight’s crescent forecast.</p><button type="button" class="cal-pill-btn" onclick="calOpenSettings()">Set location</button></div>';
    var y = d.getFullYear(), mo = d.getMonth() + 1, da = d.getDate(), se = sunEvents(y, mo, da, LOC.lat, LOC.lon), me = moonEvents(y, mo, da, LOC.lat, LOC.lon);
    var out = '<div class="cm-place"><b>' + esc(locLabel()) + '</b><div class="cm-times"><span><small>Sunset</small>' + tfmt(se.set) + '</span><span><small>Moonrise</small>' + tfmt(me.rise) + '</span><span><small>Moonset</small>' + tfmt(me.set) + '</span></div>';
    if(se.set){
      var k = Math.floor((se.set - 2451550.09766) / 29.530588861), conj = newMoonJD(k), hrs = (se.set - conj) * 24;
      if(hrs >= 0 && hrs < 72){
        var c = crescentAt(se.set, LOC.lat, LOC.lon);
        out += '<div class="cm-cres"><b>Crescent this evening</b><small>' + Math.round(hrs) + ' hours after the new moon, ' + c.alt.toFixed(1) + '° up at sunset.</small><span class="cm-zone z' + c.zone + '">' + ZONE[c.zone] + '</span></div>';
      } else if(hrs < 0 && hrs > -30){
        out += '<div class="cm-cres"><b>Crescent this evening</b><small>The new moon has not yet happened at sunset, so no crescent can be seen.</small></div>';
      }
    }
    return out + '</div>';
  }
  window.calOpenSettings = function(){ st.setOpen = true; st.view = 'today'; render(); window.scrollTo(0, document.body.scrollHeight); };
  function moonBody(){ return '<button type="button" class="cal-link cm-back" onclick="calView(\'today\')">‹ Today</button><div id="cal-moon" ontouchstart="calMoonTS(event)" ontouchend="calMoonTE(event)">' + moonHTML() + '</div>'; }
  function moonRefresh(){ var el = document.getElementById('cal-moon'); if(!el) return false; el.innerHTML = moonHTML(); return true; }
  function moonStop(){}
  var swipeX = null;
  window.calMoonTS = function(e){ swipeX = e.touches && e.touches[0] ? e.touches[0].clientX : null; };
  window.calMoonTE = function(e){
    if(swipeX === null || !e.changedTouches || !e.changedTouches[0]) return;
    var dx = e.changedTouches[0].clientX - swipeX; swipeX = null;
    if(Math.abs(dx) > 40) window.calMoonStep(dx < 0 ? 1 : -1);
  };
  document.addEventListener('keydown', function(e){
    if(st && st.view === 'moon' && document.getElementById('cal-moon')){
      if(e.key === 'ArrowLeft') window.calMoonStep(-1); else if(e.key === 'ArrowRight') window.calMoonStep(1);
    }
  });

  /* ---- Today / Month / Year ---- */
  function tabs(){
    return '<div class="cal-tabs" role="tablist">' + [['today','Today'],['month','Month'],['year','Year']].map(function(x){
      return '<button type="button" role="tab" aria-selected="' + (st.view === x[0]) + '" class="' + (st.view === x[0] ? 'on' : '') + '" onclick="calView(\'' + x[0] + '\')">' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function upRow(u){
    st.list.push(u.e);
    var inner = '<span class="cl-dot k-' + u.e.kind + '"></span><span class="cal-ev-t"><b>' + esc(evTitle(u.e)) + '</b><small>' + u.h.d + ' ' + esc(MONTHS[u.h.m - 1][0]) + ' · ' + esc(sdate(u.g)) + ' · ' + inDays(u.n) + '</small></span>' + (u.e.open ? '<span class="cal-chev">›</span>' : '');
    return u.e.open ? '<button type="button" class="cl-row" onclick="calOpen(' + (st.list.length - 1) + ')">' + inner + '</button>' : '<div class="cl-row">' + inner + '</div>' + practicesHTML(u.e);
  }
  function todayBody(){
    st.list = [];
    var t = itoday(), h = hijriOf(t), m = moonInfo(new Date());
    var evNow = eventsOn(h, t, ALL);
    var out = '<section class="cal-sky"><div class="sk-top"><span class="sk-med"><b>' + h.d + '</b></span>'
      + '<span class="sk-txt"><b>' + esc(MONTHS[h.m - 1][0]) + '</b><small>' + h.y + ' AH · ' + esc(WD_LONG[today().getDay()] + ' ' + gText(today())) + '</small></span>'
      + '<span class="sk-moon">' + moonSVG(78, m.p) + '</span></div>'
      + (arDate(t) ? '<div class="sk-ar" dir="rtl" lang="ar">' + esc(arDate(t)) + '</div>' : '')
      + '<div class="sk-foot"><span>' + esc(m.name) + ' · ' + m.lit + '% lit</span><span class="sk-link" role="button" tabindex="0" onclick="calMoon()">Follow the moon ›</span></div>'
      + '<div class="sk-sub">' + esc(nextMonthLine(t, h)) + ' · ' + esc(methodName(METHOD)) + (afterSunset() ? ' · new day from sunset' : '') + '</div></section>';
    if(evNow.length) out += '<section class="cal-sec"><h2>Today</h2>' + evNow.map(function(e){ return eventRow(e, h, t); }).join('') + '</section>';
    var up = upcoming(6);
    out += '<section class="cal-sec"><h2>Ahead</h2>' + (up.length ? '<div class="cl-list">' + up.map(upRow).join('') + '</div>' : '<p class="cal-none">Nothing recorded in the coming year.</p>') + '</section>';
    return out;
  }
  function monthFirstFor(y, m){
    var t = itoday(), th = hijriOf(t), first = addDays(t, -(th.d - 1)), steps = (y * 12 + m) - (th.y * 12 + th.m);
    for(var i = 0; i < Math.abs(steps); i++){
      if(steps > 0) first = addDays(first, monthLen(first));
      else { var pv = addDays(first, -1); first = addDays(pv, -(hijriOf(pv).d - 1)); }
    }
    return first;
  }
  function yearBody(){
    var t = itoday(), th = hijriOf(t), y = st.vy, counts = {};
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
  function locLabel(){ return LOC ? (LOC.name || 'Your location') : 'Not set'; }
  function settingsBox(){
    var out = '<p class="cal-foot">' + esc(methodName(METHOD)) + (OFFSET ? ' (adjusted ' + (OFFSET > 0 ? '+1' : '−1') + ' day)' : '') + (LOC ? ' · ' + esc(locLabel()) : '')
      + '. <button type="button" class="cal-link" onclick="calSetOpen()">Calendar settings</button></p>';
    if(!st.setOpen) return out;
    out += '<div class="cal-set"><h3>Where you are</h3><p class="cal-none">' + (LOC ? esc(locLabel()) + ' · ' + LOC.lat.toFixed(2) + '°, ' + LOC.lon.toFixed(2) + '°' : 'Not set. It is used for moonrise, moonset, sunset and the crescent forecast, and stays on this device.') + '</p>'
      + '<div class="cal-set-row"><button type="button" class="cal-pill-btn" onclick="calUseGPS()">Use my location</button><input type="search" class="cal-city" placeholder="Search a city" oninput="calCitySearch(this.value)" aria-label="Search a city"></div>'
      + '<p class="cal-none" id="cal-loc-msg">' + esc(st.locMsg || '') + '</p><div id="cal-cities" class="cal-cities">' + citiesHTML() + '</div>'
      + '<h3>How months start</h3>'
      + METHODS.map(function(x){
          var off = x.loc && !LOC;
          return '<button type="button" class="cal-method' + (METHOD === x.id ? ' on' : '') + (off ? ' off' : '') + '" onclick="calMethod(\'' + x.id + '\')"' + (off ? ' aria-disabled="true"' : '') + '><b>' + esc(x.name) + '</b><small>' + esc(x.note) + (off ? ' (Set your location first.)' : '') + '</small></button>';
        }).join('')
      + '<h3>Local sighting</h3><p class="cal-none">Where the month is announced by sighting, move the dates by a day.</p><div class="cal-off">'
      + [[-1,'A day earlier'],[0,'As calculated'],[1,'A day later']].map(function(x){ return '<button type="button" class="' + (x[0] === OFFSET ? 'on' : '') + '" onclick="calOffset(' + x[0] + ')">' + x[1] + '</button>'; }).join('')
      + '</div><p class="cal-none cal-fine">Moonrise, sunset and visibility are calculated, not observed, and can differ from sighting by a day.</p></div>';
    return out;
  }
  function citiesHTML(){
    var q = (st.cityQ || '').toLowerCase().trim(), list = [];
    CITIES.forEach(function(c, i){ if(!q || c[0].toLowerCase().indexOf(q) !== -1) list.push(i); });
    st.cityList = list.slice(0, 8);
    if(!st.cityList.length) return '<p class="cal-none">No city by that name in the list. Use “Use my location” instead.</p>';
    return st.cityList.map(function(i, j){ return '<button type="button" class="cal-city-b" onclick="calPickCity(' + j + ')">' + esc(CITIES[i][0]) + '</button>'; }).join('');
  }
  function nearestCity(lat, lon){
    var best = null, bd = 1e9;
    CITIES.forEach(function(c){ var dx = (c[2] - lon) * Math.cos(rad(lat)), dy = c[1] - lat, dd = Math.sqrt(dx * dx + dy * dy) * 111; if(dd < bd){ bd = dd; best = c; } });
    return bd < 60 ? best[0] : '';
  }
  function setLoc(l){
    LOC = l; try { localStorage.setItem(LOC_KEY, JSON.stringify(l)); } catch(e){}
    st.locMsg = ''; render();
  }
  function body(){
    var v = st.view === 'month' ? monthBody() : st.view === 'year' ? yearBody() : st.view === 'moon' ? moonBody() : todayBody();
    return '<div class="cal-top"><h1 class="cal-h1">Calendar</h1></div>' + tabs() + v + settingsBox();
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
  function ordSuffix(n){ var r = n % 100; return (r >= 11 && r <= 13) ? 'th' : ['th','st','nd','rd','th','th','th','th','th','th'][n % 10]; }
  function bannerHTML(){
    var t = itoday(), h = hijriOf(t), m = moonInfo(new Date()), evNow = eventsOn(h, t, ALL), up = upcoming(1)[0], line;
    if(evNow.length) line = '<span class="cb-k k-' + evNow[0].kind + '"></span>Today · ' + esc(evTitle(evNow[0])) + (evNow.length > 1 ? ' +' + (evNow.length - 1) : '');
    else if(up) line = 'Next · ' + esc(evTitle(up.e)) + ' · ' + inDays(up.n);
    else line = esc(nextMonthLine(t, h));
    return '<button type="button" class="cal-banner" onclick="openCalendar()" aria-label="Open the calendar. Today is ' + esc(hText(h) + ', ' + gText(today())) + '">'
      + '<span class="cb-row"><span class="sk-med"><b>' + h.d + '<sup>' + ordSuffix(h.d) + '</sup></b></span><span class="cb-m"><b>' + esc(MONTHS[h.m - 1][0]) + ' ' + h.y + '</b><small>' + esc(sdate(today())) + ' · ' + esc(m.name) + '</small></span>' + moonSVG(44, m.p) + '</span>'
      + (arDate(t) ? '<span class="cb-ar" dir="rtl" lang="ar">' + esc(arDate(t)) + '</span>' : '')
      + '<span class="cb-next"><span class="cb-t">' + line + '</span><span class="cb-c">›</span></span></button>';
  }
  window.calendarStripHTML = function(){
    try {
      var banner = bannerHTML();
      var t = itoday(), h = hijriOf(t), evNow = eventsOn(h, t, ALL), up = upcoming(1)[0], line;
      if(evNow.length) line = '<i class="k-' + evNow[0].kind + '"></i>Today · ' + esc(evTitle(evNow[0])) + (evNow.length > 1 ? ' +' + (evNow.length - 1) : '');
      else if(up) line = 'Next · ' + esc(evTitle(up.e)) + ' · ' + inDays(up.n);
      else line = esc(nextMonthLine(t, h));
      return banner + '<button type="button" class="cal-strip" onclick="openCalendar()" aria-label="Open the calendar. Today is ' + esc(hText(h) + ', ' + gText(today())) + '">'
        + '<span class="cs-d"><b>' + h.d + '</b> ' + esc(MONTHS[h.m - 1][0]) + ' ' + h.y + '</span><span class="cs-ev">' + line + '</span><span class="cs-c">›</span></button>';
    } catch(e){ return ''; }
  };
  window.calMarkHTML = function(){
    return '<button class="cal-mark" onclick="openCalendar()" aria-label="Calendar"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2"></rect><path d="M3.5 10h17M8 3.5v3M16 3.5v3"></path></svg></button>';
  };
  window.calNav = function(dir){
    if(dir > 0) setMonthFrom(addDays(st.first, st.len));
    else { var p = addDays(st.first, -1); setMonthFrom(addDays(p, -(hijriOf(p).d - 1))); }
    var t = itoday(), th = hijriOf(t);
    st.sel = (st.y === th.y && st.m === th.m) ? th.d - 1 : 0;
    render();
  };
  window.calToday = function(){ var t = itoday(), h = hijriOf(t); setMonthFrom(addDays(t, -(h.d - 1))); st.sel = h.d - 1; render(); };
  window.calView = function(v){
    moonStop();
    if(v === 'today'){ var t = itoday(), h = hijriOf(t); setMonthFrom(addDays(t, -(h.d - 1))); st.sel = h.d - 1; }
    if(v === 'year') st.vy = st.y;
    st.view = v; render();
  };
  window.calMoon = function(){ st.md = today(); st.view = 'moon'; render(); moonRefresh(); window.scrollTo(0, 0); };
  window.calMoonStep = function(n){ st.md = addDays(st.md, n); moonRefresh(); };
  window.calYear = function(n){ st.vy += n; render(); };
  window.calGoMonth = function(y, m){
    var f = monthFirstFor(y, m), t = itoday(), th = hijriOf(t);
    setMonthFrom(f); st.sel = (y === th.y && m === th.m) ? th.d - 1 : 0; st.view = 'month'; render();
  };
  window.calSetOpen = function(){ st.setOpen = !st.setOpen; render(); };
  window.calCitySearch = function(v){ st.cityQ = v; var el = document.getElementById('cal-cities'); if(el) el.innerHTML = citiesHTML(); };
  window.calPickCity = function(j){ var c = CITIES[st.cityList[j]]; if(c) setLoc({ lat:c[1], lon:c[2], tz:c[3], name:c[0], src:'city' }); };
  window.calUseGPS = function(){
    var msg = document.getElementById('cal-loc-msg');
    if(!navigator.geolocation){ st.locMsg = 'This device cannot share its location. Pick a city instead.'; if(msg) msg.textContent = st.locMsg; return; }
    if(msg) msg.textContent = 'Asking your phone for your location…';
    navigator.geolocation.getCurrentPosition(function(pos){
      var lat = Math.round(pos.coords.latitude * 100) / 100, lon = Math.round(pos.coords.longitude * 100) / 100, tz = 'UTC';
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch(e){}
      var near = nearestCity(lat, lon);
      setLoc({ lat:lat, lon:lon, tz:tz, name:near ? 'Near ' + near : 'Your location', src:'gps' });
    }, function(){ st.locMsg = 'Your phone did not share its location. Pick a city instead.'; var m2 = document.getElementById('cal-loc-msg'); if(m2) m2.textContent = st.locMsg; }, { timeout:12000, maximumAge:3600000 });
  };
  window.calMethod = function(id){
    var m = METHODS.filter(function(x){ return x.id === id; })[0];
    if(!m || (m.loc && !LOC)) return;
    METHOD = id; try { localStorage.setItem(METHOD_KEY, id); } catch(e){}
    var t = itoday(), h = hijriOf(t); setMonthFrom(addDays(t, -(h.d - 1))); st.sel = h.d - 1; st.vy = h.y; render();
  };
  window.calOffset = function(n){
    OFFSET = n; try { localStorage.setItem(OFF_KEY, String(n)); } catch(e){}
    var t = itoday(), h = hijriOf(t); setMonthFrom(addDays(t, -(h.d - 1))); st.sel = h.d - 1; st.vy = h.y; render();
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
    + '.cal-prac{margin:.1rem 0 .7rem 1.55rem;font-size:.88rem;line-height:1.45}.cal-prac summary{cursor:pointer;color:var(--k);font-weight:700;font-size:.8rem;letter-spacing:.04em;list-style:none;padding:.15rem 0}.cal-prac summary::-webkit-details-marker{display:none}.cal-prac summary::after{content:" ›";display:inline-block;transition:transform .15s}.cal-prac[open] summary::after{transform:rotate(90deg)}.cal-prac h4{margin:.6rem 0 .15rem;font-size:.82rem;font-weight:700;color:var(--ink,#222)}.cal-prac ul{margin:0;padding-left:1.1rem}.cal-prac li{margin:.2rem 0}.cal-prac-open{background:none;border:0;padding:0;font:inherit;color:var(--k);font-weight:600;cursor:pointer;text-align:left}.cal-prac-open:hover{text-decoration:underline}'
    + '.cd-lock{overflow:hidden}#cal-dua{position:fixed;inset:0;z-index:300;display:flex;flex-direction:column;background:var(--bg,#faf5ea);color:var(--ink,#222)}.cd-bar{flex:none;display:flex;align-items:center;gap:.6rem;padding:calc(env(safe-area-inset-top,0px) + .6rem) .9rem .6rem;background:var(--green,#123528);color:#faf5ea}.cd-bar b{flex:1;font-size:1rem;font-weight:600}.cd-bar button{flex:none;width:2.2rem;height:2.2rem;border-radius:50%;border:0;background:rgba(250,245,234,.16);color:inherit;font-size:1.5rem;line-height:1;cursor:pointer}.cd-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:.6rem .6rem calc(env(safe-area-inset-bottom,0px) + 1.2rem)}.cd-page{max-width:40rem;margin:0 auto;padding:.4rem .4rem 0}.cd-page h3{margin:1.3rem 0 .3rem;font-size:1rem;font-weight:700;color:var(--gold,#b8934a)}.cd-page p{margin:.5rem 0;line-height:1.55}.cd-page ul{margin:.4rem 0;padding-left:1.2rem}.cd-page li{margin:.3rem 0;line-height:1.5}.cd-dua{margin:.9rem 0;padding:.9rem 1rem;border:1px solid var(--paper-edge,#ddd);border-radius:12px;background:var(--card,#fff)}.cd-ar{font-family:UthmanicHafs,Amiri,serif;font-size:1.55rem;line-height:2.15;text-align:center;margin:.2rem 0 .7rem}.cd-tr{font-style:italic;color:var(--ink-soft,#555);font-size:.95rem}.cd-en{font-size:1rem}.cd-credit{max-width:40rem;margin:1.4rem auto 0;font-size:.8rem;opacity:.8;text-align:center}.cd-credit a{color:inherit;font-weight:700}.cd-err,.cd-wait{max-width:40rem;margin:.8rem auto;font-size:.9rem;text-align:center;opacity:.85}'
    + '.cal-prac-links a{color:var(--k);font-weight:600;text-decoration:none}.cal-prac-links a:hover{text-decoration:underline}.cal-prac-from{margin:.6rem 0 0;font-size:.74rem;opacity:.7;font-style:italic}.cal-ev-w .cal-prac{margin-left:.2rem}'
    + '.cl-row{position:relative;display:flex;align-items:center;gap:.8rem;width:100%;text-align:left;padding:.65rem .3rem .65rem 0;color:var(--ink,#222)}.cl-dot{flex:none;width:1.1rem;height:1.1rem;border-radius:50%;background:var(--k);border:3px solid var(--bg,#faf5ea);box-shadow:0 0 0 1.5px var(--k);z-index:1;margin-left:.25rem}'
    + '.cal-years{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:.5rem!important}.cal-ym{align-items:center!important;text-align:center!important;padding:.6rem .3rem!important}.cal-ym b{font-size:.85rem}.cal-ym small{font-size:.62rem!important}.ym-n{width:1.5rem;height:1.5rem;border-radius:50%;border:1.5px solid var(--gold,#a47a1f);color:var(--gold,#a47a1f);font-size:.75rem;font-weight:700;display:flex;align-items:center;justify-content:center}.ym-dots{display:flex;gap:.15rem;min-height:.5rem;flex-wrap:wrap;justify-content:center}.ym-dots i{width:.45rem;height:.45rem;border-radius:50%;background:var(--k)}'
    + '.cm-sky{width:100%;border-radius:22px;border:1px solid rgba(230,201,122,.55);background:linear-gradient(170deg,#0b1722,#17314a 70%,#1d4a46);color:#f4efdc;padding:.8rem .8rem 1rem;display:flex;flex-direction:column;align-items:center;gap:.5rem}.cm-arch{position:relative;width:100%;max-width:26rem;aspect-ratio:320/200}.cm-arch>svg{position:absolute;inset:0;width:100%;height:100%}'
    + '.cm-mark{position:absolute;transform:translate(-50%,-50%);filter:drop-shadow(0 0 16px rgba(236,229,201,.45));pointer-events:none;transition:left .25s,top .25s}.cm-end{position:absolute;bottom:0;font-size:.7rem;opacity:.75}.cm-end.l{left:2%}.cm-end.r{right:2%}'
    + '.cm-sky .cm-date small{color:rgba(244,239,220,.8)}.cm-sky .cm-ctl button{background:rgba(255,255,255,.1);border:1px solid rgba(230,201,122,.5);color:#f4efdc}.cm-sky .cm-ctl button.pl{background:#e6c97a;color:#17314a;border-color:#e6c97a}'
    + '@media (max-width:899px){.cm-big .cal-moon{width:170px;height:170px}}'
    + '.cal-set{display:flex;flex-direction:column;gap:.5rem;padding:.9rem;border:1px solid var(--paper-edge,#ddd);border-radius:16px;background:var(--card,#fff)}.cal-set h3{margin:.4rem 0 0;font-size:1rem}.cal-fine{font-size:.75rem!important}'
    + '.cal-set-row{display:flex;gap:.5rem;flex-wrap:wrap}.cal-pill-btn{padding:.5rem 1rem;border-radius:999px;background:var(--accent-green,#1E5540);color:#fff;font-weight:700;font-size:.85rem}.cal-city{flex:1;min-width:8rem;padding:.5rem .8rem;border-radius:999px;border:1.5px solid var(--paper-edge,#ccc);background:var(--bg,#fff);color:var(--ink,#222);font-size:.9rem}'
    + '.cal-cities{display:flex;flex-wrap:wrap;gap:.35rem}.cal-city-b{padding:.35rem .75rem;border-radius:999px;border:1.5px solid var(--paper-edge,#ccc);font-size:.8rem;color:var(--ink,#222)}'
    + '.cal-method{display:flex;flex-direction:column;align-items:flex-start;gap:.15rem;text-align:left;padding:.65rem .8rem;border:1.5px solid var(--paper-edge,#ddd);border-radius:12px;color:var(--ink,#222)}.cal-method small{color:var(--ink-soft,#666);font-size:.76rem}.cal-method.on{border-color:var(--gold,#a47a1f);background:color-mix(in srgb,var(--gold,#a47a1f) 10%,var(--card,#fff))}.cal-method.off{opacity:.55}'
    + '.cm-place{width:100%;display:flex;flex-direction:column;gap:.5rem;padding:.8rem;border:1px solid var(--paper-edge,#ddd);border-radius:16px;background:var(--card,#fff);text-align:center;align-items:center}.cm-times{display:grid;grid-template-columns:repeat(3,1fr);gap:.4rem;width:100%}.cm-times span{display:flex;flex-direction:column;font-weight:700}.cm-times small{font-weight:400;color:var(--ink-soft,#666);font-size:.72rem}'
    + '.cm-cres{display:flex;flex-direction:column;gap:.15rem;padding-top:.5rem;border-top:1px solid var(--paper-edge,#e6dcc2);width:100%}.cm-cres small{color:var(--ink-soft,#666);font-size:.8rem}.cm-zone{font-weight:700;font-size:.9rem}.cm-zone.zA,.cm-zone.zB{color:var(--accent-green,#1E5540)}.cm-zone.zC{color:#a47a1f}.cm-zone.zD{color:var(--ink-soft,#666)}'
    + '.cm-note{font-size:.78rem!important;margin:0}.cm-strip{display:flex;gap:.35rem;overflow-x:auto;width:100%;padding:.3rem .1rem .5rem;scroll-snap-type:x proximity}.cm-strip .cm-cell{flex:none;width:3.6rem;scroll-snap-align:center}'
    + '.ch-link{color:#e6c97a;font-weight:600;cursor:pointer}.ch-mo{font-size:.8rem;opacity:.85;margin-top:-.35rem}'
    + '.cm-back{align-self:flex-start;margin-bottom:-.4rem;font-size:.95rem;text-decoration:none}.cm-h{margin:.3rem 0 .2rem;font-size:1.3rem}'
    + '#cal-moon{display:flex;flex-direction:column;gap:.7rem;align-items:center;text-align:center}.cm-big{margin:.3rem 0}.cm-big .cal-moon{filter:drop-shadow(0 6px 18px rgba(0,0,0,.25))}'
    + '.cm-date{display:flex;flex-direction:column;gap:.15rem}.cm-date b{font-size:1.3rem}.cm-date small,.cm-speed{color:var(--ink-soft,#666);font-size:.85rem}'
    + '.cm-ctl{display:none;gap:.6rem}@media (min-width:900px){.cm-ctl{display:flex}.cm-hint{display:none}}.cm-hint{color:rgba(244,239,220,.7);font-size:.8rem}.cm-reset{color:#e6c97a!important}.cm-ctl button{width:2.8rem;height:2.8rem;border-radius:50%;background:var(--card,#fff);border:1px solid var(--paper-edge,#ddd);font-size:1.2rem;color:var(--ink,#222)}'
    + '.cm-grid{display:none}'
    + '.cm-cell{display:flex;flex-direction:column;align-items:center;gap:.1rem;padding:.4rem .1rem;border-radius:12px;color:var(--ink,#222)}.cm-cell.sel{background:color-mix(in srgb,var(--gold,#a47a1f) 22%,var(--card,#fff))}.cm-cell b{font-size:.95rem}.cm-cell.key b{color:var(--gold,#a47a1f)}.cm-cell small{font-size:.62rem;color:var(--ink-soft,#666)}'
    + '.cm-cards{display:grid;grid-template-columns:1fr 1fr;gap:.7rem;width:100%}.cm-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:.15rem;padding:1rem .6rem;border:1px solid var(--paper-edge,#ddd);border-radius:14px;background:var(--card,#fff)}'
    + '.cm-card.now{border:2px solid var(--gold,#a47a1f)}.cm-tag{position:absolute;top:.5rem;left:.5rem;font-size:.6rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;background:color-mix(in srgb,var(--accent-green,#1E5540) 18%,var(--card,#fff));color:var(--accent-green,#1E5540);padding:.15rem .45rem;border-radius:999px}.cm-card b{font-size:1.05rem;margin-top:.3rem}.cm-card small{color:var(--ink-soft,#666);font-size:.8rem}'
    + '.cal-link{color:var(--accent-green,#1E5540);text-decoration:underline;font-size:inherit}.cal-off{display:flex;gap:.4rem}.cal-off button{flex:1;padding:.5rem .3rem;border-radius:10px;border:1.5px solid var(--paper-edge,#ccc);font-size:.8rem;color:var(--ink-soft,#666)}.cal-off button.on{border-color:var(--accent-green,#1E5540);color:var(--ink,#222);font-weight:700}'
    /* the home banner: a phone-width card; wide screens keep the slim line in the header row */
    + '.cal-banner{display:flex;flex-direction:column;gap:.75rem;width:calc(100% - 1.6rem);max-width:36rem;margin:1rem auto 0;padding:1.2rem 1.3rem;border-radius:22px;text-align:left}'
    + '.cb-row{display:flex;align-items:center;gap:.8rem}.cb-n{font-size:3.2rem;font-weight:700;line-height:1;font-family:"Cormorant Garamond","Crimson Pro",Georgia,serif}.cb-m{display:flex;flex-direction:column;line-height:1.2;flex:1;min-width:0}.cb-m b{font-size:1.12rem}.cb-m small{opacity:.8;font-size:.88rem}'
    + '.cal-banner{gap:.45rem;padding:.7rem 1rem;border-radius:18px}.cal-banner .sk-med{width:3.3rem;height:3.3rem}.cal-banner .sk-med b{font-size:1.35rem}.cal-banner .sk-med sup{font-size:.55em;margin-left:1px;vertical-align:baseline;position:relative;top:-.45em}.cal-banner .cb-m b{font-size:1.02rem}.cal-banner .cb-m small{font-size:.8rem}.cal-banner .cb-ar{font-size:.98rem;padding-top:.4rem}.cal-banner .cb-c{width:1.8rem;height:1.8rem}.cal-banner .cb-next{font-size:.86rem}'
    /* As wide as the two tiles below it together (two 148px tiles and the gap); with three to a row, the width of the row. */
    + '.cal-banner{width:calc(296px + .6rem);max-width:calc(100% - 1.6rem)}'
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
