import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const canonical =
  'With `--data-source live` (Framework Host 1.1.0 or later), `-c` does not change reads: without a Pro license, `Retrieve` still fails with `ProFeatureNotLicensedException` and `RetrieveMultiple` returns an empty collection with a warning; use `--data-source auto` or a Pro license instead. Other Pro features with a safe mock substitute still follow `-c`.';
const obsolete = 'Does not apply to `--data-source live`';

for (const file of ['src/content/docs/cli/reference/run.mdx', 'public/llms-full.txt']) {
  test(`${file}: contratto di -c con live allineato`, () => {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(text.split(canonical).length - 1 >= 2, 'frase canonica almeno due volte');
    assert.ok(!text.includes(obsolete), 'frase obsoleta assente');
  });
}

const guideLink = '[Endpoint security holds the host connection](/how-to/endpoint-security-holds-the-host-connection/)';
const startupSentence = `If the host is running and listening but the health check still fails, see ${guideLink}.`;

for (const file of ['src/content/docs/cli/reference/run.mdx', 'public/llms-full.txt']) {
  test(`${file}: rimandi alla guida endpoint security prima di Examples e in See Also`, () => {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const at = text.indexOf(startupSentence);
    assert.ok(at >= 0, 'rimando startup presente');
    assert.equal(text.split(startupSentence).length - 1, 1, 'rimando startup unico');
    assert.ok(at < text.indexOf('## Examples', at), 'prima di Examples');
    assert.equal(text.split(`- ${guideLink} — What to do when the host runs but the CLI cannot connect to it`).length - 1, 1, 'See Also unico');
  });
}
