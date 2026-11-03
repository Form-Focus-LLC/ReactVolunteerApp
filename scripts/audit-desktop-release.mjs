import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function verifyDesktopAdvisories(report, exceptions, now = Date.now()) {
  if (report?.auditReportVersion !== 2 || !report.vulnerabilities || report.error) throw new Error('Incomplete npm audit report');
  const vulnerabilities = report.vulnerabilities;
  if (!Object.keys(vulnerabilities).length) return 0;
  if (!Number.isFinite(Date.parse(exceptions.expiresAt)) || Date.parse(exceptions.expiresAt) <= now) {
    throw new Error('Desktop packaging security exception expired; review the upstream dependency graph.');
  }
  function permitted(name) {
    // npm can report mutually dependent packaging packages. Traverse the whole
    // reachable graph once, requiring actual reviewed advisory leaves as proof.
    const pending = [name], visited = new Set();
    let advisories = 0;
    while (pending.length) {
      const dependency = pending.pop();
      if (visited.has(dependency)) continue;
      visited.add(dependency);
      const entry = vulnerabilities[dependency];
      if (!entry || entry.severity !== 'moderate' || !Array.isArray(entry.via) || !entry.via.length) return false;
      for (const advisory of entry.via) {
        if (typeof advisory === 'string') pending.push(advisory);
        else if (exceptions.advisories?.some(allowed => allowed.package === advisory.name && allowed.severity === advisory.severity && allowed.url === advisory.url)) advisories++;
        else return false;
      }
    }
    return advisories > 0;
  }
  const rejected = Object.keys(vulnerabilities).filter(name => !permitted(name));
  if (rejected.length) throw new Error(`Unreviewed desktop dependency advisories: ${rejected.join(', ')}`);
  return Object.keys(vulnerabilities).length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = spawnSync('npm', ['audit', '--workspace', '@watershed/desktop', '--include=dev', '--json'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', maxBuffer: 20 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (result.error || result.signal || ![0, 1].includes(result.status)) throw result.error || new Error('npm audit failed');
  const exceptions = JSON.parse(readFileSync(new URL('../desktop/security-exceptions.json', import.meta.url), 'utf8'));
  const count = verifyDesktopAdvisories(JSON.parse(result.stdout), exceptions);
  console.log(`Desktop audit: ${count} reviewed moderate packaging paths; no unreviewed advisories. Exception review due ${exceptions.expiresAt}.`);
}
