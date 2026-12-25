/* Offline support: caches the app shell, fonts, images and every text on the
   first visit.

   The page, the texts in content/ and the app's own app.js and styles.css are
   STALE-WHILE-REVALIDATE: the saved copy is shown at once (a cold start no
   longer waits on the network) and each is refreshed in the background, so a
   correction or code fix reaches phones on their next launch with a
   connection, no bump needed. (The old worker was cache-first for everything,
   which froze the app permanently when a deploy missed sw.js; this cannot,
   because every launch refreshes the saved copies.)
   Everything else (fonts, images, icons, manifest) stays cache-first: it's
   large, it doesn't change, and it's what makes the app work with no signal. */
const CACHE = 'sacredtexts-v451'; // bump this whenever you update index.html
const CORE = ['./', './index.html', './styles.css', './app.js', './survey.js', './submit.js', './calendar.js', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png',
  './fonts/UthmanicHafs.otf', './fonts/Amiri-Regular.woff', './fonts/Amiri-Bold.woff',
  './img/medallion.png', './img/header-bismillah.png'];

/* The texts: content/<section>/<piece>.json, next to this file. */
const CONTENT_URL = new URL('./content/', self.location.href).href;

/* The page's own script and stylesheet: they change with the code, like the
   page itself, so they are fetched the same way as the texts. */
const APP_FILES = ['./app.js', './survey.js', './submit.js', './calendar.js', './styles.css'].map(u => new URL(u, self.location.href).href);

/* Downloaded recitations live in their own cache, opened by the page rather
   than by this worker. It is listed here so the cleanup below spares it.

   This matters more than it looks. The cleanup deletes every cache whose name
   is not the current one — which is right for the app shell, and was quietly
   fatal for audio: a listener downloads all seven portions over the masjid
   wifi, a typo fix ships, and 150MB disappears on next launch with nothing
   said. Audio is expensive to fetch and must outlive app versions, so its
   cache name carries no version and is never swept.

   Anything added here must likewise be version-free, or it will be collected
   on the very next release. The name must be the page's own: AUDIO_CACHE in
   index.html. It once drifted (renamed here only), and every release then
   swept the downloads anyway. */
const AUDIO_CACHE = 'mawlid-audio';
const KEEP = [CACHE, AUDIO_CACHE];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      /* cache:'reload' bypasses the browser's HTTP cache. addAll() does NOT do
         this by default, and the consequence was ugly: a newly installed
         worker could precache the PREVIOUS index.html — the copy still sitting
         in the HTTP cache from before the deploy — and then the timeout path
         below would serve that stale page whenever the network was slow. The
         app appeared to update, then flipped back to the old build on the next
         refresh. Always fetch the shell fresh at install. */
      .then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))
        .then(() => precacheContent(c)))
      .then(() => self.skipWaiting())
  );
});

/* Folders whose pieces are fetched when opened, not at install: see loadCatalog() in app.js. */
const LAZY_FOLDERS = ['sohbets'];

/* Every text listed in content/index.json (the section folders) and in each
   folder's index.json (its pieces), so the app works offline from the first
   visit. Best effort, unlike the shell above: a missing or broken text must
   never stop a new worker from installing, or one typo would leave every
   installed app stuck on its old version. Whatever fails here is cached the
   first time the page asks for it. */
async function precacheContent(cache){
  const get = url => fetch(new Request(url, { cache: 'reload' }));
  try {
    const folders = await (await get('./content/index.json')).json();
    await Promise.allSettled(folders.map(async folder => {
      const dir = './content/' + folder + '/';
      const listing = await get(dir + 'index.json');
      if (!listing.ok) return;
      const names = await listing.clone().json();
      await cache.put(dir + 'index.json', listing);
      /* A lazy folder (the sohbets, thousands of files) keeps only its
         catalog; each piece is cached the first time it is opened. */
      if (LAZY_FOLDERS.includes(folder)) {
        const catalog = await get(dir + 'catalog.json');
        if (catalog.ok) await cache.put(dir + 'catalog.json', catalog);
        return;
      }
      await Promise.allSettled(names.map(async name => {
        const resp = await get(dir + name + '.json');
        if (resp.ok) await cache.put(dir + name + '.json', resp);
      }));
    }));
  } catch (e) { /* no listing to read: the page fills the cache as it loads */ }
}

/* The other apps (Mawalid, the Dalāʾil app) are served from this same origin, so they
   share one cache storage: caches.keys() lists theirs too. Sweeping "everything not
   ours" deleted their offline copies every time this app updated, and they then would
   not open with no signal. Only ever delete caches that carry one of our own prefixes
   (the old nhacademy-v is the name this app had before it was renamed). Same rule as
   the Mawalid app's worker. */
const OWN = ['sacredtexts-v', 'nhacademy-v'];
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => OWN.some(p => k.indexOf(p) === 0) && KEEP.indexOf(k) === -1).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  /* Calendar data (Hijri dates, moon times) comes from other sites. The service worker must not keep
     these: the app stores its own copy, and a cache-first copy here would freeze the dates. */
  try { const h = new URL(req.url).hostname; if (h === 'api.aladhan.com' || h === 'aa.usno.navy.mil') return; } catch (_) {}

  /* The page itself: shown straight from the saved copy, and refreshed from
     the network in the background for the next launch. Waiting on the network
     first is what made a cold start slow on a weak signal. With nothing saved
     yet, the network answers. */
  if (req.mode === 'navigate') {
    e.respondWith(
      caches.match('./index.html').then(cached => {
        /* Ask the network, not the HTTP cache, or a stale copy is stored and served as though current. */
        const net = fetch(new Request(req.url, { cache: 'no-store' })).then(resp => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE).then(c => c.put('./index.html', copy)).catch(() => {});
          }
          return resp;
        });
        if (cached) { e.waitUntil(net.catch(() => {})); return cached; }
        return net.catch(() => caches.match('./index.html'));
      })
    );
    return;
  }

  /* A text, or the app's script or styles: the saved copy at once, refreshed
     in the background (so a correction shows on the next launch). */
  if (isFresh(req.url)) {
    e.respondWith(staleWhileRevalidate(e, req));
    return;
  }

  e.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(resp => {
        /* Cache same-origin successes AND opaque cross-origin responses.
           The Google Fonts stylesheet is fetched no-cors, so it comes back
           opaque with status 0 and resp.ok === false — without the opaque
           check it was never cached, and the Arabic font quietly fell back
           to a system font offline. */
        if (resp && (resp.ok || resp.type === 'opaque')) {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return resp;
      }).catch(() => {
        /* Handing back HTML for a stylesheet or font request just breaks it. */
        return Response.error();
      });
    })
  );
});

/* Files that change with each release and must not wait for a cache bump:
   the texts (content/…json) and the app's own script and stylesheet. */
function isFresh(url){
  const u = new URL(url);
  const bare = u.origin + u.pathname;
  return (url.startsWith(CONTENT_URL) && u.pathname.endsWith('.json')) || APP_FILES.includes(bare);
}

/* Serve the saved copy immediately and refresh it from the network in the
   background. 'no-cache' makes the browser revalidate its own HTTP-cached
   copy, so an unchanged file costs a small 304 rather than a download. With
   no saved copy yet, the network answers. A new release (sw.js changing)
   still precaches everything fresh at install, so only fixes that ship
   without a version bump arrive a launch later. */
function staleWhileRevalidate(e, req){
  return caches.match(req).then(cached => {
    const net = fetch(new Request(req, { cache: 'no-cache' })).then(resp => {
      if (resp.ok) {
        const copy = resp.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return resp;
    });
    if (cached) { e.waitUntil(net.catch(() => {})); return cached; }
    return net.catch(() => Response.error());
  });
}
