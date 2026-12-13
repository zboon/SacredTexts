#!/usr/bin/env python3
"""Import the Sohbet Archive into content/sohbets/.

usage: scripts/import-sohbets.py <SohbetArchive>/public/data content/sohbets

One JSON file per sohbet, named after its archive slug. Each file keeps the
archive's own fields (slug, title, date, location, language, categories,
sourceSite, wordCount, body) and adds the fields the app reads
(titleArabic, titleEnglish, shaykh, latin, prose, verses).

Also writes index.json (the slugs, in archive order) and catalog.json (the
small listing the app loads at start-up; each sohbet's own file is fetched
only when it is opened).
"""
import collections, json, os, re, sys

src, out = sys.argv[1], sys.argv[2]
SHAYKH = 'nazim'   # the archive is Maulana Shaykh Nazim's sohbets, 1979-2013

index = json.load(open(os.path.join(src, 'sohbet-index.json'), encoding='utf-8'))
titles = collections.Counter(e['title'].strip().lower() for e in index)

def paragraphs(body):
    paras = [re.sub(r'\s*\n\s*', ' ', p).strip() for p in re.split(r'\n\s*\n', body.strip())]
    return [p for p in paras if p]

def write(path, obj):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write('\n')

os.makedirs(out, exist_ok=True)
catalog, slugs, seen = [], [], set()
for e in index:
    d = json.load(open(os.path.join(src, 'sohbets', e['slug'] + '.json'), encoding='utf-8'))
    title = d['title'].strip()
    # Favourites are keyed by titleEnglish, so it must be unique.
    unique = title if titles[title.lower()] == 1 else '%s · %s' % (title, d['date'] or d['slug'])
    if unique in seen:   # same title and date: fall back to the slug
        unique = '%s · %s' % (title, d['slug'])
    seen.add(unique)
    piece = dict(d)
    piece.update({
        'titleArabic': title,
        'titleEnglish': unique,
        'shaykh': SHAYKH,
        'latin': True,
        'prose': True,
        'verses': [{'ar': p, 'tr': '', 'en': ''} for p in paragraphs(d['body'])],
    })
    write(os.path.join(out, d['slug'] + '.json'), piece)
    slugs.append(d['slug'])
    catalog.append({
        'slug': d['slug'], 'titleArabic': title, 'titleEnglish': unique, 'shaykh': SHAYKH,
        'date': d['date'] or '', 'location': d['location'] or '',
        'language': d['language'], 'categories': d['categories'], 'wordCount': d['wordCount'],
    })

write(os.path.join(out, 'index.json'), slugs)
write(os.path.join(out, 'catalog.json'), catalog)
print(len(slugs), 'sohbets')
