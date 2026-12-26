/** PROXAL=<folder of Proxal> node --test .github/validate.test.mjs */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const proxal = path.resolve(process.env.PROXAL ?? '../Proxal');
const script = fileURLToPath(new URL('validate.mjs', import.meta.url));
const example = path.join(proxal, 'examples', 'hello-plugin');
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-'));
after(() => fs.rmSync(repo, { recursive: true }));

const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo, encoding: 'utf8' }).trim();
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const commit = () => { git('add', '-A'); git('commit', '-qm', 'x', '--allow-empty'); return git('rev-parse', 'HEAD'); };
const PROSE = 'Greets you when you join, and counts who says hello in the chat of the server.\nTurn it on in the dashboard.\n';

/** The example of the docs, made ready to be submitted. */
function plugin(id, change = {}) {
  fs.cpSync(example, path.join(repo, id), { recursive: true });
  const manifest = { ...JSON.parse(fs.readFileSync(path.join(example, 'manifest.json'), 'utf8')), id, author: 'alice', ...change };
  write(`${id}/manifest.json`, JSON.stringify(manifest));
  write(`${id}/README.md`, PROSE);
  write(`${id}/LICENSE`, PROSE);
}

git('init', '-q', '-b', 'main');
write('README.md', 'x');
plugin('greeter');
const main = commit();

/** What is wrong with a pull request that does `change`. */
function check(change, env = {}) {
  git('checkout', '-q', '--detach', main);
  change();
  const { stdout, stderr } = spawnSync(process.execPath, [script, proxal, commit(), main], { cwd: repo, encoding: 'utf8', env: { ...process.env, CI: '', GITHUB_STEP_SUMMARY: '', PR_AUTHOR: 'Alice', TRUSTED: 'false', ...env } });
  assert.match(stdout, /to fix\.|All good\./, stderr);
  return stdout;
}

test('takes a new plugin, and an update of it', () => {
  assert.match(check(() => plugin('waver')), /All good/);
  assert.match(check(() => plugin('greeter', { version: '1.0.10' })), /All good/);
});

test('checks every plugin without a base', () => {
  assert.match(execFileSync(process.execPath, [script, proxal, main], { cwd: repo, encoding: 'utf8', env: { ...process.env, CI: '' } }), /All good/);
});

const edit = (file, text) => () => { plugin('waver'); write(`waver/${file}`, text); };
for (const [name, change, expected] of [
  ['an update without a new version', () => write('greeter/README.md', PROSE + PROSE), /has to go up from 1\.0\.0/],
  ['an older version', () => plugin('greeter', { version: '0.9.0' }), /has to go up/],
  ['somebody else as the author', () => plugin('waver', { author: 'bob' }), /has to be your GitHub name, Alice/],
  ['a folder that is not the id', () => { plugin('waver'); fs.renameSync(path.join(repo, 'waver'), path.join(repo, 'other')); }, /the folder is called other/],
  ['the name of a bundled plugin', () => plugin('bedwars'), /comes with a plugin of this name/],
  ['an unknown permission', () => plugin('waver', { permissions: ['everything'] }), /no permission "everything"/],
  ['an unknown dependency', () => plugin('waver', { dependencies: ['nope'] }), /depends on nope/],
  ['two plugins', () => { plugin('waver'); plugin('other'); }, /one pull request is for one plugin/],
  ['a change to the checks', () => { plugin('waver'); write('.github/validate.mjs', ''); }, /validate\.mjs: is not part of a plugin/],
  ['a removed plugin', () => fs.rmSync(path.join(repo, 'greeter'), { recursive: true }), /open an issue/],
  ['no license', () => { plugin('waver'); fs.rmSync(path.join(repo, 'waver/LICENSE')); }, /LICENSE is missing/],
  ['an empty README', edit('README.md', 'hi'), /says next to nothing/],
  ['a tab without its file', () => { plugin('waver'); fs.rmSync(path.join(repo, 'waver/dashboard/tab.js')); }, /no dashboard\/tab\.js/],
  ['a broken schema', edit('config.schema.json', '[{"key":"a","type":"toggle","default":1,"label":"A"}]'), /default of a/],
  ['broken code', edit('index.js', 'module.exports = {'), /no valid JavaScript/],
  ['minified code', edit('index.js', `/*${'a'.repeat(600)}*/`), /Minified/],
  ['eval', edit('index.js', 'eval ("1")'), /reviewer cannot read/],
  ['a shell', edit('index.js', "require('node:child_process')"), /may not use/],
  ['a package', edit('index.js', "require('axios')"), /requires axios/],
  ['a computed require', edit('index.js', "require('a' + 'b')"), /not a plain name/],
  ['a file outside', edit('index.js', "require('../greeter/index.js')"), /outside the plugin/],
  ['the login', edit('index.js', "'/data/auth_cache'"), /Microsoft login/],
  ['invisible characters', edit('index.js', "'\u202e'"), /invisible/],
  ['a binary', edit('helper.node', 'x'), /does not belong/],
  ['a fake image', edit('a.png', 'x'), /is no PNG/],
  ['a large file', edit('a.json', `"${'a'.repeat(300_000)}"`), /larger than 256 KB/],
  ['a link', () => { plugin('waver'); fs.symlinkSync('/etc/passwd', path.join(repo, 'waver/a.md')); }, /links and submodules/],
]) test(`refuses ${name}`, () => assert.match(check(change), expected));

test('nobody changes the plugin of somebody else', () => {
  assert.match(check(() => plugin('greeter', { version: '2.0.0', author: 'mallory' }), { PR_AUTHOR: 'mallory' }), /belongs to alice/);
});

test('a maintainer may change the rest, but plugins are checked all the same', () => {
  const trusted = { PR_AUTHOR: 'carol', TRUSTED: 'true' };
  assert.match(check(() => write('README.md', 'new'), trusted), /All good/);
  assert.match(check(() => plugin('greeter', { version: '1.0.0' }), trusted) + check(() => write('greeter/index.js', '{'), trusted), /no valid JavaScript/);
});
