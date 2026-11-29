// These directories/files are project notes or repository metadata, never
// application inputs. The workflow always starts so its required gate can use
// this policy to report a lightweight success (covered by ci-changes.test.mjs).
export const nonCodePatterns = [
  'docs/**', 'doc/**', '*.md', '*.MD', 'LICENSE', 'LICENSE.*',
  '**/README.md', '**/TODO.md', '**/TODO.txt', '**/CHANGELOG.md',
  '.agents/**', '.claude/**', '.vscode/**', '.editorconfig',
  '.github/**/*.md', '.github/ISSUE_TEMPLATE/**', '.github/PULL_REQUEST_TEMPLATE/**',
];

function glob(pattern) {
  let result = '^';
  for (let i = 0; i < pattern.length; i++) {
    if (pattern.slice(i, i + 3) === '**/') { result += '(?:.*/)?'; i += 2; }
    else if (pattern.slice(i, i + 2) === '**') { result += '.*'; i++; }
    else if (pattern[i] === '*') result += '[^/]*';
    else result += pattern[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(result + '$');
}
const ignored = nonCodePatterns.map(glob);
export const isNonCodePath = file => ignored.some(pattern => pattern.test(file));

// Changes to test/CI machinery need verification, but cannot change a hosted app.
export function isDeploymentInput(file) {
  return !isNonCodePath(file) && !file.startsWith('.github/')
    && !file.startsWith('scripts/tests/') && !file.startsWith('app/tests/')
    && !['scripts/ci-change-policy.mjs', 'scripts/ci-changes.mjs', 'scripts/check-ci-whitespace.mjs', 'scripts/frontend-release-scope.mjs'].includes(file);
}
