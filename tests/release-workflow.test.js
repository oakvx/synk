import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const workflow=read('.github/workflows/release.yml');

test('releases are published only by hand and default to artifacts only',()=>{
  assert.match(workflow,/^on:\r?\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow,/^  (?:push|schedule|pull_request):/m);
  assert.match(workflow,/default: artifacts-only/);
  assert.match(workflow,/refs\/heads\/master/);
});
test('publication waits for the full CI and verifies checksum and provenance',()=>{
  assert.match(workflow,/uses: \.\/\.github\/workflows\/ci\.yml/);
  assert.match(workflow,/needs: checks/);
  assert.match(workflow,/sha256sum --check/);
  assert.match(workflow,/sourceCommit!==process\.env\.GITHUB_SHA/);
  assert.match(workflow,/--target "\$GITHUB_SHA"/);
  assert.match(workflow,/persist-credentials: false/);
});
test('an existing tag is never overwritten and only an rc is marked prerelease',()=>{
  assert.match(workflow,/git\/ref\/tags\/\$TAG/);
  assert.doesNotMatch(workflow,/--clobber|--force/);
  assert.match(workflow,/== \*-rc\.\* \]\]; then FLAGS\+=\(--prerelease --latest=false\)/);
});
test('the release gate is not cancelled by later branch runs',()=>{
  const ci=read('.github/workflows/ci.yml');
  assert.match(ci,/cancel-in-progress: \$\{\{ !inputs\.release_pipeline \}\}/);
  assert.match(workflow,/release_pipeline: true/);
});
