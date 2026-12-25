/* "Add yours": readers can send in a qasida, a biography or a tariqa for review, and the reviewer
   (opened only from a link ending in #review) approves them. Loaded on demand by app.js, so it costs
   nothing at start-up. Submissions go to the Supabase project in SESSION_CONFIG, into the table made by
   docs/submissions-setup.sql. Nothing is shown to other readers until it is approved and added to
   content/ by the reviewer; the sender sees their own items as "pending" on their device. */
(function(){
  var KEY = 'st-submissions', LAST = 'st-submit-last', PASS = 'st-review-pass';
  var KINDS = {
    qasida:    { name:'a qasida or dua', fields:[
      ['titleEnglish','Title (English)',1,'line'], ['titleArabic','Title (Arabic)',0,'line'],
      ['ar','Original text (Arabic)',1,'area','Separate verses with a blank line.'], ['tr','Transliteration',0,'area','Same number of verses as above.'],
      ['en','English translation',0,'area','Same number of verses as above.'], ['source','Where it is from (poet, book, link)',1,'line'] ] },
    biography: { name:'a biography', fields:[
      ['titleEnglish','Name',1,'line'], ['titleArabic','Name (Arabic)',0,'line'], ['dates','Born and died (as you know them)',0,'line'],
      ['text','Life story',1,'area','Separate paragraphs with a blank line.'], ['source','Where it is from (book, link)',1,'line'] ] },
    turuq:     { name:'information about a tariqa', fields:[
      ['titleEnglish','Name of the order',1,'line'], ['titleArabic','Name (Arabic)',0,'line'],
      ['text','What to tell readers',1,'area','Separate paragraphs with a blank line.'], ['source','Where it is from (book, link)',1,'line'] ] }
  };
  var MAXLEN = 8000;
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function lsGet(k, d){ try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch(e){ return d; } }
  function lsSet(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
  function client(){
    if(!SESSION_CONFIG || !SESSION_CONFIG.url || !SESSION_CONFIG.key) return Promise.reject(new Error('not set up'));
    return loadSupabase().then(function(sb){ return window.__stSb || (window.__stSb = sb.createClient(SESSION_CONFIG.url, SESSION_CONFIG.key)); });
  }
  function paras(t){ return String(t || '').split(/\n\s*\n/).map(function(x){ return x.trim(); }).filter(Boolean); }
  function slug(t){ return String(t || 'piece').toLowerCase().replace(/^\s*\d+\s*·\s*/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'piece'; }

  /* A submission turned into the JSON of a content piece (see content/README.md). */
  function pieceOf(kind, p){
    var note = p.source ? 'Source: ' + p.source : '';
    if(kind === 'qasida'){
      var a = paras(p.ar), t = paras(p.tr), e = paras(p.en), n = Math.max(a.length, t.length, e.length), v = [];
      for(var i = 0; i < n; i++) v.push({ ar:a[i] || '', tr:t[i] || '', en:e[i] || '' });
      return { category:'qasida', group:'qasidas', titleArabic:p.titleArabic || '', titleEnglish:p.titleEnglish, note:note, verses:v };
    }
    var body = paras(p.text);
    if(p.dates) body.unshift(p.dates);
    return { titleArabic:p.titleArabic || '', titleEnglish:p.titleEnglish, latin:true, prose:true, note:note, verses:body.map(function(x){ return { ar:x, tr:'', en:'' }; }) };
  }
  var FOLDER = { qasida:'qasidas', biography:'biographies', turuq:'turuqs' };

  var css = '#st-sub{position:fixed;inset:0;z-index:9999;background:var(--bg,#FAF5EA);color:var(--ink,#26281F);overflow:auto;-webkit-overflow-scrolling:touch}'
    + '#st-sub .sb{max-width:680px;margin:0 auto;padding:1rem 1rem 4rem}#st-sub h2{font-size:1.35rem;margin:.4rem 0 .2rem}#st-sub p.sm,#st-sub small{color:var(--ink-soft,#6B6A5C)}'
    + '#st-sub label{display:block;margin:.8rem 0 .2rem;font-weight:600;font-size:.92rem}#st-sub input,#st-sub textarea{width:100%;box-sizing:border-box;font:inherit;padding:.55rem .65rem;border:1px solid var(--gold-soft,#D8C193);border-radius:10px;background:var(--card,#fff);color:inherit}'
    + '#st-sub textarea{min-height:7rem}#st-sub .hp{position:absolute;left:-9999px;height:0;overflow:hidden}'
    + '#st-sub button{font:inherit;cursor:pointer;border-radius:999px;border:1px solid var(--gold,#B8934A);background:transparent;color:inherit;padding:.5rem 1rem;margin:.3rem .3rem 0 0}'
    + '#st-sub button.go{background:var(--gold,#B8934A);color:#fff}#st-sub .x{float:right}#st-sub .msg{margin:.7rem 0;font-weight:600}'
    + '#st-sub .it{border:1px solid var(--gold-soft,#D8C193);border-radius:12px;padding:.7rem .8rem;margin:.6rem 0;background:var(--card,#fff)}#st-sub .it b{display:block}#st-sub pre{white-space:pre-wrap;word-break:break-word;font-size:.78rem;background:rgba(0,0,0,.05);padding:.5rem;border-radius:8px;max-height:14rem;overflow:auto}'
    + '.sub-add{display:inline-block;margin:.6rem 0 0;font:inherit;cursor:pointer;border:1px solid var(--gold,#B8934A);background:transparent;color:inherit;border-radius:999px;padding:.4rem .9rem}';
  if(!document.getElementById('st-sub-css')){ var sty = document.createElement('style'); sty.id = 'st-sub-css'; sty.textContent = css; document.head.appendChild(sty); }

  function shell(inner){
    var o = document.getElementById('st-sub');
    if(!o){ o = document.createElement('div'); o.id = 'st-sub'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); document.body.appendChild(o); document.body.style.overflow = 'hidden'; }
    o.innerHTML = '<div class="sb"><button type="button" class="x" onclick="stSubClose()" aria-label="Close">Close ×</button>' + inner + '</div>';
    o.scrollTop = 0; return o;
  }
  window.stSubClose = function(){ var o = document.getElementById('st-sub'); if(o) o.remove(); document.body.style.overflow = ''; };

  /* ---- sending ---- */
  window.stSubmit = function(kind){
    var K = KINDS[kind]; if(!K) return;
    var mine = lsGet(KEY, []).filter(function(x){ return x.kind === kind; });
    shell('<h2>Add ' + esc(K.name) + '</h2><p class="sm">Everything sent is read by a reviewer before it appears in the app. Please send only text you are free to share, and say where it comes from.</p>'
      + '<form id="st-sub-f" onsubmit="return stSubSend(\'' + kind + '\', event)">'
      + K.fields.map(function(f){
          return '<label for="sf-' + f[0] + '">' + esc(f[1]) + (f[2] ? '' : ' <small>(optional)</small>') + '</label>' + (f[4] ? '<small>' + esc(f[4]) + '</small>' : '')
            + (f[3] === 'area' ? '<textarea id="sf-' + f[0] + '"' + (f[0] === 'ar' ? ' dir="rtl" lang="ar"' : '') + ' maxlength="' + MAXLEN + '"' + (f[2] ? ' required' : '') + '></textarea>' : '<input id="sf-' + f[0] + '"' + (f[0] === 'titleArabic' ? ' dir="rtl" lang="ar"' : '') + ' maxlength="200"' + (f[2] ? ' required' : '') + '>');
        }).join('')
      + '<label for="sf-contact">Your email <small>(optional, only if the reviewer may need to ask you something)</small></label><input id="sf-contact" type="email" maxlength="120" autocomplete="email">'
      + '<div class="hp" aria-hidden="true"><label>Website<input id="sf-website" tabindex="-1" autocomplete="off"></label></div>'
      + '<p class="msg" id="st-sub-m" role="status"></p><button type="submit" class="go">Send for review</button></form>'
      + (mine.length ? '<h2>Sent from this device</h2>' + mine.map(function(x){ return '<div class="it"><b>' + esc(x.title) + '</b><small>Pending review · ' + esc(new Date(x.at).toLocaleDateString()) + '</small></div>'; }).join('') : ''));
  };
  window.stSubSend = function(kind, ev){
    ev.preventDefault();
    var K = KINDS[kind], m = document.getElementById('st-sub-m'), payload = {};
    if(document.getElementById('sf-website').value) return false;                 /* a bot filled the hidden box */
    if(Date.now() - lsGet(LAST, 0) < 60000){ m.textContent = 'Please wait a minute before sending another.'; return false; }
    K.fields.forEach(function(f){ payload[f[0]] = document.getElementById('sf-' + f[0]).value.trim(); });
    var btn = ev.target.querySelector('button.go'); btn.disabled = true; m.textContent = 'Sending…';
    client().then(function(c){
      return c.from('submissions').insert({ kind:kind, payload:payload, contact:document.getElementById('sf-contact').value.trim() || null, device:(function(){ try { return localStorage.getItem('mawlid-client-id') || null; } catch(e){ return null; } })() });
    }).then(function(r){
      if(r && r.error) throw r.error;
      var l = lsGet(KEY, []); l.unshift({ kind:kind, title:payload.titleEnglish, at:Date.now() }); lsSet(KEY, l.slice(0, 50)); lsSet(LAST, Date.now());
      shell('<h2>Thank you</h2><p>Your ' + esc(K.name.replace(/^an? /, '')) + ' was sent. It will show here as pending until a reviewer has read it, and appears in the app for everyone once approved.</p><button type="button" class="go" onclick="stSubClose()">Done</button>');
    }).catch(function(){ btn.disabled = false; m.textContent = 'It could not be sent. Check your connection and try again; what you wrote is still here.'; });
    return false;
  };

  /* ---- reviewing (the link ending in #review) ---- */
  function pass(){ try { return sessionStorage.getItem(PASS) || ''; } catch(e){ return ''; } }
  function loginView(msg){
    shell('<h2>Review</h2><p class="sm">Enter the reviewer passphrase.</p><form onsubmit="return stRevLogin(event)"><input id="rv-p" type="password" autocomplete="current-password" required><p class="msg" id="rv-m">' + esc(msg || '') + '</p><button class="go" type="submit">Open</button></form>');
  }
  window.stReview = function(){
    if(!pass()){ loginView(); return; }
    shell('<h2>Review</h2><p class="msg" id="rv-m">Loading…</p><div id="rv-l"></div>');
    client().then(function(c){ return c.rpc('review_list', { p:pass() }); }).then(function(r){
      if(r.error) throw r.error;
      REV = r.data || []; paintReview();
    }).catch(function(e){ try { sessionStorage.removeItem(PASS); } catch(_){} loginView('Could not open: ' + (e && e.message ? e.message : 'check the passphrase and the setup SQL') + '.'); });
  };
  window.stRevLogin = function(ev){ ev.preventDefault(); try { sessionStorage.setItem(PASS, document.getElementById('rv-p').value); } catch(e){} stReview(); return false; };
  var REV = [], SHOWN = 'pending';
  function paintReview(){
    var m = document.getElementById('rv-m'), l = document.getElementById('rv-l'); if(!l) return;
    var rows = REV.filter(function(x){ return x.status === SHOWN; });
    m.innerHTML = ['pending','approved','rejected'].map(function(s){ var n = REV.filter(function(x){ return x.status === s; }).length; return '<button type="button"' + (s === SHOWN ? ' class="go"' : '') + ' onclick="stRevShow(\'' + s + '\')">' + s + ' (' + n + ')</button>'; }).join('');
    l.innerHTML = rows.length ? rows.map(function(x){
      var piece = pieceOf(x.kind, x.payload || {});
      return '<div class="it"><b>' + esc(x.payload && x.payload.titleEnglish) + '</b><small>' + esc(x.kind) + ' · ' + esc(new Date(x.created_at).toLocaleString()) + (x.contact ? ' · ' + esc(x.contact) : '') + '</small>'
        + '<pre>' + esc(JSON.stringify(piece, null, 2)) + '</pre>'
        + '<small>Save as content/' + FOLDER[x.kind] + '/' + esc(slug(piece.titleEnglish)) + '.json, then add "' + esc(slug(piece.titleEnglish)) + '" to that folder’s index.json.</small><br>'
        + '<button type="button" onclick="stRevCopy(' + x.id + ')">Copy JSON</button>'
        + (x.status !== 'approved' ? '<button type="button" class="go" onclick="stRevSet(' + x.id + ',\'approved\')">Approve</button>' : '')
        + (x.status !== 'rejected' ? '<button type="button" onclick="stRevSet(' + x.id + ',\'rejected\')">Reject</button>' : '') + '</div>';
    }).join('') : '<p class="sm">Nothing here.</p>';
  }
  window.stRevShow = function(s){ SHOWN = s; paintReview(); };
  window.stRevCopy = function(id){
    var x = REV.filter(function(r){ return r.id === id; })[0]; if(!x) return;
    var t = JSON.stringify(pieceOf(x.kind, x.payload || {}), null, 2);
    if(navigator.clipboard) navigator.clipboard.writeText(t).catch(function(){}); 
  };
  window.stRevSet = function(id, status){
    client().then(function(c){ return c.rpc('review_set', { p:pass(), sid:id, new_status:status }); }).then(function(r){
      if(r.error) throw r.error;
      REV.forEach(function(x){ if(x.id === id) x.status = status; }); paintReview();
    }).catch(function(e){ alert('Could not save: ' + (e && e.message ? e.message : 'error')); });
  };
})();
