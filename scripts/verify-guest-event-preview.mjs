import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Read-only post-deploy checks. Deliberately pinned to the development project.
const project = 'tillerystreettrail-dev';
const origin = `https://${project}.web.app`;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const localHtml = readFileSync(new URL('../app/dist/index.html', import.meta.url), 'utf8');
const assetPath = localHtml.match(/src="(\/assets\/[^" ]+\.js)"/)?.[1];
assert.ok(assetPath, 'Build the development frontend before checking deployment');
const page = await fetch(`${origin}/events`, { cache: 'no-store' });
assert.equal(page.status, 200);
assert.ok((await page.text()).includes(assetPath), 'Hosting is not serving the local build');
assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
const csp = page.headers.get('content-security-policy') || '';
assert.ok(csp.includes(`https://us-central1-${project}.cloudfunctions.net`));
assert.ok(!csp.includes('https://us-central1-tillerystreettrail.cloudfunctions.net'));
const asset = await fetch(`${origin}${assetPath}`);
assert.equal(asset.status, 200);
assert.equal(digest(Buffer.from(await asset.arrayBuffer())), digest(readFileSync(new URL(`../app/dist${assetPath}`, import.meta.url))), 'Published asset differs from local build');
const waiverPath = '/agreements/apf-adult-minor-waiver-e22ec427c44e.pdf';
const waiver = await fetch(`${origin}${waiverPath}`);
assert.equal(waiver.status, 200);
assert.ok(waiver.headers.get('content-type')?.includes('application/pdf'));
assert.equal(digest(Buffer.from(await waiver.arrayBuffer())), 'e22ec427c44e839ae2ef3cb4f27ff5aea7e9aab78b960aab7d94be19a0764146');
for (const name of ['submitGuestEventRegistration', 'requestGuestEventDeletion', 'manageGuestEventRegistrations']) {
  const url = `https://us-central1-${project}.cloudfunctions.net/${name}`;
  for (const requestOrigin of [origin, 'https://untrusted.example']) {
    const response = await fetch(url, { method: 'OPTIONS', headers: {
      Origin: requestOrigin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-firebase-appcheck',
    } });
    if (requestOrigin === origin) {
      assert.equal(response.status, 204, `${name} preflight`);
      assert.equal(response.headers.get('access-control-allow-origin'), origin, `${name} allowed origin`);
    } else assert.equal(response.headers.get('access-control-allow-origin'), null, `${name} rejects unrelated origins`);
  }
  for (const appCheckToken of [null, 'invalid-preview-test-token']) {
    const response = await fetch(url, { method: 'POST', headers: {
      Origin: origin, 'Content-Type': 'application/json', ...(appCheckToken ? { 'X-Firebase-AppCheck': appCheckToken } : {}),
    }, body: JSON.stringify({ data: {} }) });
    assert.equal(response.status, 401, `${name} rejects ${appCheckToken ? 'invalid' : 'missing'} App Check`);
    assert.equal((await response.json()).error?.status, 'UNAUTHENTICATED');
  }
  console.log(`${name}: CORS and missing/invalid App Check denials verified`);
}
console.log(`Verified current development assets, waiver hash, Hosting CSP, and guest endpoint denials at ${origin}/events`);
