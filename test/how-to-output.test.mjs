import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const howToDir = join(root, 'src/content/docs/how-to');
const dist = join(root, 'dist');
const SITE = 'https://docs.xrmghost.tech';

const RSS_EXCLUDED = ['windows-smart-app-control', 'endpoint-security-holds-the-host-connection'];
const NEWEST = 'zz-fixture-newest';
const OLDEST = 'zz-fixture-oldest';
const NODATE = 'zz-fixture-nodate';
const NESTED_DIR = 'zz-fixture-nested';
const NESTED = `${NESTED_DIR}/deep`;
const fixtureFile = (id) => join(howToDir, `${id}.mdx`);

function writeFixture(id, date) {
  mkdirSync(dirname(fixtureFile(id)), { recursive: true });
  const dateLine = date ? `date: ${date}\n` : '';
  writeFileSync(
    fixtureFile(id),
    `---\ntitle: "Fixture ${id}"\ndescription: "Temporary fixture ${id}."\n${dateLine}---\n\nTemporary.\n`,
  );
}

function removeFixtures() {
  for (const id of [NEWEST, OLDEST, NODATE]) rmSync(fixtureFile(id), { force: true });
  rmSync(join(howToDir, NESTED_DIR), { recursive: true, force: true });
}

function build() {
  return spawnSync('npx', ['astro', 'build'], { cwd: root, encoding: 'utf8', shell: false });
}

const read = (p) => readFileSync(join(dist, p), 'utf8');

// Estrae i "how-to/<id>" nell'ordine in cui compaiono.
const orderIn = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

// Elenco ricorsivo dei .mdx sotto how-to/, con id = percorso relativo senza estensione.
function listEntries(dir = howToDir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (d.isDirectory()) return listEntries(join(dir, d.name), `${prefix}${d.name}/`);
    if (!d.name.endsWith('.mdx') || (prefix === '' && d.name === 'index.mdx')) return [];
    if (d.name.startsWith('zz-fixture-')) return [];
    return [{ id: `${prefix}${d.name.replace(/\.mdx$/, '')}`, file: join(dir, d.name) }];
  });
}

// Le voci esistenti, con la data letta dal frontmatter.
function existingEntries() {
  return listEntries()
    .filter((e) => !e.id.startsWith(`${NESTED_DIR}/`))
    .map(({ id, file }) => {
      const date = readFileSync(file, 'utf8').match(/^date:\s*(\S+)/m)?.[1];
      assert.ok(date, `${id} must carry a date`);
      return { id, date };
    });
}

// Ordine atteso = data decrescente, poi id crescente.
const sortEntries = (entries) =>
  [...entries].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id),
  );

before(() => removeFixtures());
after(() => removeFixtures());

test('landing, feed, sitemap e alternate sul build con fixture datate', () => {
  try {
    writeFixture(NEWEST, '2026-12-31');
    writeFixture(OLDEST, '2026-01-01');
    writeFixture(NESTED, '2026-10-20');
    const r = build();
    assert.equal(r.status, 0, `build failed:\n${r.stdout}\n${r.stderr}`);

    const entries = [
      ...existingEntries(),
      { id: NEWEST, date: '2026-12-31' },
      { id: OLDEST, date: '2026-01-01' },
      { id: NESTED, date: '2026-10-20' },
    ];
    const expected = sortEntries(entries).map((e) => e.id);
    const dateOf = Object.fromEntries(entries.map((e) => [e.id, e.date]));
    // Date esplicite delle voci consegnate, oltre a quelle lette dal frontmatter.
    for (const id of ['first-plugin-local-run', 'windows-smart-app-control']) {
      assert.equal(dateOf[id], '2026-10-08', `${id} date`);
    }
    assert.equal(dateOf['endpoint-security-holds-the-host-connection'], '2026-11-16', 'endpoint guide date');
    for (const id of ['assert-expected-exceptions', 'debug-plugin-visual-studio-without-profiler']) {
      assert.equal(dateOf[id], '2026-10-27', `${id} date`);
    }
    assert.ok(expected.includes(NESTED), 'nested fixture in inventory');

    const landing = read('how-to/index.html');
    const landingOrder = orderIn(
      landing,
      /<li>\s*<a href="https:\/\/docs\.xrmghost\.tech\/how-to\/([^"]+?)\/">/g,
    );
    assert.deepEqual(landingOrder, expected, 'landing order');

    const rss = read('rss.xml');
    assert.equal(read('how-to/rss.xml'), rss, 'legacy feed matches canonical feed');
    const items = rss.split('<item>').slice(1);
    const rssOrder = items.map((i) => i.match(/<link>[^<]*?\/how-to\/([^<]+?)\/<\/link>/)[1]);
    assert.deepEqual(rssOrder, expected.filter((id) => !RSS_EXCLUDED.includes(id)), 'rss order');
    for (const id of RSS_EXCLUDED) assert.ok(!rss.includes(id), `${id} absent from rss`);

    // Per ogni item RSS: l'URL corrisponde alla data attesa
    for (const item of items) {
      const id = item.match(/<link>[^<]*?\/how-to\/([^<]+?)\/<\/link>/)[1];
      const pub = new Date(item.match(/<pubDate>([^<]+)</)[1]).toISOString().slice(0, 10);
      assert.equal(pub, dateOf[id], `rss pubDate for ${id}`);
    }

    // Campi e link assoluti
    assert.match(rss, /<title>XrmGhost Docs — How-to guides<\/title>/);
    assert.match(rss, /<link>https:\/\/docs\.xrmghost\.tech\/how-to\/<\/link>/);
    for (const item of items) {
      assert.match(item, /<title>[^<]+<\/title>/);
      assert.match(item, /<description>[^<]+<\/description>/);
      assert.match(item, /<pubDate>[^<]+<\/pubDate>/);
      assert.match(item, new RegExp(`<link>${SITE}/how-to/[^<]+/</link>`));
    }
    assert.equal(new Date(items[0].match(/<pubDate>([^<]+)</)[1]).toISOString().slice(0, 10), '2026-12-31');
    assert.equal(
      new Date(items.at(-1).match(/<pubDate>([^<]+)</)[1]).toISOString().slice(0, 10),
      '2026-01-01',
    );

    // La landing non e' una voce del feed
    assert.ok(!rssOrder.includes('index'));
    assert.ok(items.every((item) => !item.includes(`<link>${SITE}/how-to/</link>`)), 'landing excluded from items');

    // Sitemap
    const sitemap = readdirSync(dist)
      .filter((f) => /^sitemap-\d+\.xml$/.test(f))
      .map((f) => read(f))
      .join('\n');
    assert.ok(sitemap.includes(`<loc>${SITE}/how-to/</loc>`), '/how-to/ in sitemap');

    // Canonical feed discovery on every docs page.
    const alt = `<link rel="alternate" type="application/rss+xml" title="XrmGhost Docs — How-to guides" href="/rss.xml"`;
    const hasAlt = (html) => html.replace(/\s+/g, ' ').includes(alt) ||
      (/rel="alternate"/.test(html) && html.includes('href="/rss.xml"'));
    assert.ok(hasAlt(landing), 'alternate on /how-to/');
    assert.ok(hasAlt(read('how-to/first-plugin-local-run/index.html')), 'alternate on how-to/*');
    assert.ok(hasAlt(read('faq/index.html')), 'alternate on /faq/');
    assert.ok(hasAlt(read('overview/index.html')), 'alternate on /overview/');
    for (const url of ['https://www.youtube.com/@xrmghostdev', 'https://www.linkedin.com/company/xrmghost']) {
      assert.ok(landing.includes(`href="${url}"`), 'social link');
      const jsonLd = JSON.parse(landing.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
      assert.ok(jsonLd.isPartOf.sameAs.includes(url), 'social sameAs');
    }
    assert.ok(!read('how-to/rss.xml').includes('rel="alternate"'));
    // Il head globale resta intatto
    assert.ok(landing.includes('application/ld+json'));
    assert.ok(landing.includes('api.pirsch.io/pa.js'));

    // Sidebar: /how-to/ compare una sola volta nel gruppo
    const sidebarLinks = landing.match(/<a href="\/how-to\/"/g) ?? [];
    assert.equal(sidebarLinks.length, 1, 'single /how-to/ sidebar entry');
  } finally {
    removeFixtures();
  }
});

test('una voce how-to senza data fa fallire la build nominando il file', () => {
  try {
    writeFixture(NODATE, null);
    const r = build();
    assert.notEqual(r.status, 0, 'build must fail');
    assert.ok(`${r.stdout}${r.stderr}`.includes(NODATE), 'error names the fixture');
  } finally {
    removeFixtures();
  }
});

test('nessuna fixture resta nel contenuto', () => {
  removeFixtures();
  for (const id of [NEWEST, OLDEST, NODATE]) assert.ok(!existsSync(fixtureFile(id)), id);
});

test('il comando Smart App Control firma l host al path desktop canonico in MDX e llms-full', () => {
  const canonical = '.\\bin\\net472\\win-x86\\XrmGhost.Framework.Host.exe';
  const obsolete = '.\\bin\\XrmGhost.Framework.Host.exe';
  const sources = [
    join(howToDir, 'windows-smart-app-control.mdx'),
    join(root, 'public/llms-full.txt'),
  ];
  for (const file of sources) {
    const text = readFileSync(file, 'utf8');
    assert.ok(text.includes(`Get-AuthenticodeSignature .\\xg.exe, ${canonical} | Format-List`), `${file}: path canonico`);
    assert.ok(!text.includes(obsolete), `${file}: path obsoleto`);
  }
});

test('la guida endpoint security ha sezioni in ordine, label e nessun riferimento al prodotto', () => {
  const text = readFileSync(join(howToDir, 'endpoint-security-holds-the-host-connection.mdx'), 'utf8');
  assert.match(text, /^date: 2026-11-16$/m);
  assert.match(text, /label: "Endpoint security"/);
  assert.ok(text.includes('bin\\net472\\win-x86\\XrmGhost.Framework.Host.exe'), 'layout host canonico');
  assert.match(text, /Scoop/);
  assert.match(text, /shim/);
  assert.ok(text.includes('scoop prefix xg'), 'procedura Scoop');
  assert.ok(text.includes('<that folder>\\xg.exe') && text.includes('<that folder>\\bin\\net472\\win-x86\\XrmGhost.Framework.Host.exe'), 'entrambi i percorsi da risolvere');
  const symptom = text.slice(text.indexOf('## The symptom'), text.indexOf('## 1.'));
  assert.ok(symptom.includes('Waiting for FrameworkHost'), 'sintomo: run ferma in attesa');
  assert.ok(symptom.includes('In current releases the line can stay on screen well beyond the timeout it shows; press Ctrl+C and follow the steps below.'), 'avvertimento Ctrl+C');
  const step2 = text.slice(text.indexOf('## 2.'), text.indexOf('## 3.'));
  assert.ok(step2.includes('Get-Process xg, XrmGhost.Framework.Host') && step2.includes('Stop-Process -Force'), 'chiusura xg e host con -Force');
  const note = text.slice(text.indexOf('## Temporary note'));
  assert.ok(note.includes('Ctrl+C') && !/retry once/i.test(note), 'nota finale coerente, senza retry');
  assert.match(text, /Temporary note on the startup timeout/);
  const heads = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  const wanted = ['Allow both', 'Close leftover', 'Restart', 'Confirm with your IT', 'Contacting support'];
  const idx = wanted.map((w) => heads.findIndex((h) => h.includes(w)));
  assert.ok(idx.every((i) => i >= 0), 'sezioni presenti');
  assert.deepEqual([...idx].sort((a, b) => a - b), idx, 'ordine sezioni');
  assert.doesNotMatch(text, /Smart App Control (blocks|is blocking)/);
  assert.ok(!readFileSync(join(root, 'public/llms-full.txt'), 'utf8').includes('# `xg run` fails because endpoint security'), 'guida fuori da llms-full');
});

test('rimandi alla guida endpoint security in run, Smart App Control e llms-full', () => {
  const guide = '/how-to/endpoint-security-holds-the-host-connection/';
  const run = readFileSync(join(root, 'src/content/docs/cli/reference/run.mdx'), 'utf8');
  const sac = readFileSync(join(howToDir, 'windows-smart-app-control.mdx'), 'utf8');
  const llms = readFileSync(join(root, 'public/llms-full.txt'), 'utf8');
  assert.match(run, /ADO-4286 onwards\.\n\n[^\n]*\]\(\/how-to\/endpoint-security-holds-the-host-connection\/\)/);
  assert.ok(run.slice(run.indexOf('## See Also')).includes(guide), 'See Also in run');
  assert.ok(sac.includes(guide), 'bivio in Smart App Control');
  const fork = 'If the host is already running and listening, and `xg run` still reports `host_unhealthy` or stays on `Waiting for FrameworkHost`, Smart App Control is not the cause';
  assert.ok(sac.includes(fork), 'bivio host in ascolto in MDX');
  assert.ok(llms.includes(fork), 'bivio host in ascolto in llms-full');
  assert.equal(llms.split(guide).length - 1, 3, 'llms-full: run startup, run See Also e Smart App Control');
  const startup = 'If the host is running and listening but the health check still fails, see [Endpoint security holds the host connection](' + guide + ').';
  assert.ok(run.includes(startup), 'rimando startup in run.mdx');
  assert.equal(llms.split(startup).length - 1, 1, 'rimando startup in llms-full');
  assert.ok(llms.indexOf(startup) < llms.indexOf('## Examples', llms.indexOf(startup)), 'startup prima di Examples');
  const seeAlso = '- [Endpoint security holds the host connection](' + guide + ') — What to do when the host runs but the CLI cannot connect to it';
  assert.ok(run.includes(seeAlso), 'See Also in run.mdx');
  assert.equal(llms.split(seeAlso).length - 1, 1, 'See Also in llms-full');
});
