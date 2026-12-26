/**
 * Checks plugins: node .github/validate.mjs <folder of Proxal> <head> [<base>]
 *
 * With a base only what changed since then is checked, by the rules for a pull request. Without one,
 * every plugin is. Everything is read out of git and nothing of it is ever run: it was written by strangers.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { builtinModules, stripTypeScriptTypes } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';

const [proxal, head, base] = process.argv.slice(2);
/** Whoever can push to this repository may change more than one plugin of their own. */
const { PR_AUTHOR = '', TRUSTED = 'false', GITHUB_STEP_SUMMARY } = process.env;
const trusted = TRUSTED === 'true';

const NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const FILE = /(\.(js|json|css|md|png)|^LICENSE)$/;
const REQUIRED = ['manifest.json', 'index.js', 'README.md', 'LICENSE'];
const MAX_FILE = 256 * 1024;
const MAX_PLUGIN = 1024 * 1024;
const MAX_LINE = 500;
const HIDDEN = /[\0\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
/** Not a sandbox, only what no plugin needs. Somebody still has to read the code. */
const FORBIDDEN = [
  [/\beval\s*\(|\bFunction\s*\(|\bfromCharCode\b|\batob\s*\(/, 'makes code or text a reviewer cannot read'],
  [/\b(child_process|worker_threads|inspector)\b|['"](node:)?(vm|cluster|module|repl)['"]/, 'uses a part of Node.js that plugins may not use'],
  [/\bauth_cache\b/, 'touches the Microsoft login'],
];

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const list = (...args) => git(...args).toString().split('\0').filter(Boolean);
const problems = [];
const problem = (where, text) => problems.push(`${where}: ${text}`.replace(/[\p{Cc}\s]+/gu, ' '));

// Proxal's own checks, so that what passes here also loads there.
const load = (file) => import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(fs.readFileSync(path.join(proxal, 'src/plugin', file), 'utf8')))}`);
const { parseManifest } = await load('Manifest.ts');
const { parseSchema } = await load('Schema.ts');
const bundled = fs.readdirSync(path.join(proxal, 'plugins')).filter((name) => !name.startsWith('_'));

/** The files of a folder: path inside it, mode, size and object. */
const filesOf = (commit, folder) => list('ls-tree', '-r', '-l', '-z', commit, '--', `${folder}/`).map((row) => {
  const [, mode, object, size, file] = /^(\d+) \w+ (\w+) +(\S+)\t([^]*)$/.exec(row);
  return { file: file.slice(folder.length + 1), mode, object, size: Number(size) };
});
const foldersOf = (commit) => list('ls-tree', '-d', '-z', '--name-only', commit).filter((name) => !name.startsWith('.'));
const manifestOf = (commit, folder) => {
  try {
    return JSON.parse(git('show', `${commit}:${folder}/manifest.json`).toString());
  } catch {
    return {};
  }
};
const isNewer = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }) > 0;

function checkCode(where, file, text) {
  for (const [pattern, why] of FORBIDDEN) if (pattern.test(text)) problem(where, why);
  for (const [, given] of text.matchAll(/\b(?:require|import)\s*\(([^)]*)\)/g)) {
    const name = /^\s*(['"])([^'"]+)\1\s*$/.exec(given)?.[2];
    if (!name) problem(where, 'requires something that is not a plain name');
    else if (!/^\.\.?\//.test(name) && !builtinModules.includes(name.replace(/^node:/, ''))) problem(where, `requires ${name}, but a plugin can only use its own files, Node.js and api`);
    else if (/^\./.test(name) && path.posix.join('plugin', path.posix.dirname(file), name).split('/')[0] !== 'plugin') problem(where, `requires ${name}, which is outside the plugin`);
  }
  // Only parses. A tab is a module in the browser, everything else is CommonJS.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-'));
  const copy = path.join(dir, file.startsWith('dashboard/') ? 'code.mjs' : 'code.cjs');
  fs.writeFileSync(copy, text);
  const { status, stderr } = spawnSync(process.execPath, ['--check', copy], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true });
  if (status !== 0) problem(where, `is no valid JavaScript: ${/^\w*Error: .*/m.exec(stderr)?.[0] ?? 'it cannot be parsed'}`);
}

function checkPlugin(folder) {
  const files = filesOf(head, folder);
  const names = files.map(({ file }) => file);
  const texts = new Map();
  if (bundled.includes(folder)) problem(folder, 'Proxal comes with a plugin of this name, and would use its own');
  for (const file of REQUIRED) if (!names.includes(file)) problem(folder, `${file} is missing`);
  if (files.reduce((sum, { size }) => sum + (size || 0), 0) > MAX_PLUGIN) problem(folder, 'is larger than 1 MB');

  for (const { file, mode, object, size } of files) {
    const where = `${folder}/${file}`;
    if (!/^100/.test(mode)) { problem(where, 'links and submodules are not allowed'); continue; }
    if (!FILE.test(file) || !file.split('/').every((part) => NAME.test(part)) || file.includes('node_modules/')) {
      problem(where, 'does not belong in a plugin. Allowed are .js, .json, .css, .md and .png files, and LICENSE');
      continue;
    }
    if (size > MAX_FILE) { problem(where, 'is larger than 256 KB'); continue; }
    const bytes = git('cat-file', 'blob', object);
    if (file.endsWith('.png')) {
      if (bytes.subarray(0, 8).toString('latin1') !== '\x89PNG\r\n\x1a\n') problem(where, 'is no PNG');
      continue;
    }
    const text = bytes.toString('utf8');
    if (!Buffer.from(text).equals(bytes)) problem(where, 'is not UTF-8 text');
    texts.set(file, text);
    if (!/\.(js|css|json)$/.test(file)) continue;
    if (HIDDEN.test(text)) problem(where, 'holds invisible characters');
    if (!file.endsWith('.json') && text.split('\n').some((line) => line.length > MAX_LINE)) problem(where, `has lines of more than ${MAX_LINE} characters. Minified code is not accepted`);
    if (file.endsWith('.js')) checkCode(where, file, text);
  }
  for (const file of ['README.md', 'LICENSE']) if (texts.has(file) && texts.get(file).trim().length < 80) problem(`${folder}/${file}`, 'says next to nothing');

  let manifest = null;
  try {
    if (texts.has('manifest.json')) manifest = parseManifest(JSON.parse(texts.get('manifest.json')), folder);
  } catch (err) {
    problem(`${folder}/manifest.json`, err.message);
  }
  try {
    if (texts.has('config.schema.json')) parseSchema(JSON.parse(texts.get('config.schema.json')));
  } catch (err) {
    problem(folder, err.message);
  }
  if (!manifest) return;
  if (manifest.tab && !names.includes('dashboard/tab.js')) problem(folder, 'it has a tab, but no dashboard/tab.js');
  const known = [...bundled, ...foldersOf(head)];
  for (const id of manifest.dependencies) if (!known.includes(id)) problem(`${folder}/manifest.json`, `depends on ${id}, which is neither here nor part of Proxal`);

  if (base) {
    const before = manifestOf(base, folder);
    const isNew = !foldersOf(base).includes(folder);
    if (!isNew && !isNewer(manifest.version, before.version)) problem(`${folder}/manifest.json`, `"version" has to go up from ${before.version}`);
    const owner = isNew ? manifest.author : String(before.author);
    if (!trusted && owner.toLowerCase() !== PR_AUTHOR.toLowerCase()) {
      problem(`${folder}/manifest.json`, isNew ? `"author" has to be your GitHub name, ${PR_AUTHOR}` : `this plugin belongs to ${owner}, so only they can change it`);
    } else if (!trusted && manifest.author.toLowerCase() !== owner.toLowerCase()) problem(`${folder}/manifest.json`, '"author" cannot change');
    if (GITHUB_STEP_SUMMARY) {
      const code = [...texts].filter(([file]) => file.endsWith('.js')).map(([, text]) => text).join('\n');
      const hosts = [...new Set([...code.matchAll(/\b(?:https?|wss?):\/\/[\w.-]+/g)].map(([url]) => url))];
      const asked = isNew ? [] : [before.permissions].flat();
      fs.appendFileSync(GITHUB_STEP_SUMMARY, [
        `## ${folder} ${manifest.version}, ${isNew ? 'new' : 'an update'}`, '',
        `- Permissions: ${manifest.permissions.map((name) => `\`${name}\`${!isNew && !asked.includes(name) ? ' **(new)**' : ''}`).join(', ') || 'none'}`,
        `- Addresses in the code: ${hosts.map((host) => `\`${host}\``).join(', ') || 'none'}`, '',
      ].join('\n'));
    }
  }
}

if (base) {
  const changed = list('diff', '--name-only', '--no-renames', '-z', `${base}...${head}`);
  const isPlugin = (file) => file.includes('/') && !file.startsWith('.');
  const folders = [...new Set(changed.filter(isPlugin).map((file) => file.split('/')[0]))];
  if (!trusted) {
    for (const file of changed.filter((name) => !isPlugin(name))) problem(file, 'is not part of a plugin. Only change files in the folder of yours');
    if (folders.length > 1) problem(folders.join(', '), 'one pull request is for one plugin');
  }
  const there = foldersOf(head);
  for (const folder of folders) {
    if (there.includes(folder)) checkPlugin(folder);
    else if (!trusted) problem(folder, 'to have a plugin removed, open an issue');
  }
} else foldersOf(head).forEach(checkPlugin);

for (const text of problems) console.log(process.env.CI ? `::error::${text.replaceAll('%', '%25')}` : `✗ ${text}`);
console.log(problems.length ? `${problems.length} to fix.` : 'All good.');
process.exitCode = problems.length ? 1 : 0;
