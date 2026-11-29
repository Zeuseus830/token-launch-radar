// A token-radar-01 entry (Node 22, standard library only), model radar-4.
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// pre-token protocol with the model in lib/model.ts, writes the ranked board to /output/board.json, and
// copies this repository's dashboard/ and screenshots/ to /output. Last, it writes /output/dossier.json,
// the summary the judge reads, with the vendored make.fun library.
//
// The dashboard is a static page, no framework and no network: dashboard/index.html, dashboard/app.css
// and dashboard/app.js read /output/data.js, which this program writes from the same board. The model
// is radar-4: each category is priced by its own live-token peers' median market-cap / TVL ratio,
// shrunk toward the global median by peer count AND by how widely those peers disagree (dispersion),
// and every row carries two values — the launch value if a token launched at that pricing, and the
// expected value the board ranks by, the launch value discounted by an empirical launch likelihood
// built from the snapshot's own tokenisation rates — plus a confidence grade for the evidence behind
// its price. The board covers the whole watchlist and every qualifying early row below its floor.
// radar-4 also tests the model held-out and accounts for every protocol in the snapshot, and the
// build minifies the dashboard copies it ships (comments and whitespace only, never names) so the
// whole dashboard source fits the dossier's 65,536-byte text budget; dashboard/ itself stays readable.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

/**
 * A small, careful minifier for the dashboard copies this build ships: it removes comments and
 * collapses whitespace outside strings and regexes, and nothing else — no name is shortened and
 * no text is altered, so the shipped copy reads like the source with the air let out. The
 * dossier's text budget counts every dashboard byte; radar-4's additions (the integrity strip,
 * the held-out test) pushed the readable sources past it, and the alternative — truncating the
 * file mid-function — would ship a broken page. The minified JavaScript is compile-checked here,
 * so a minifier slip fails the build instead of the dashboard.
 */
function minifyDashboardText(name: string, src: string): string {
  const isCss = name.endsWith('.css');
  // Tokenise first: strings and regexes become single atoms whose contents are never touched;
  // whitespace between atoms is decided atom by atom, so prose inside a string keeps its spaces
  // exactly (an earlier version of this pass hugged punctuation inside strings too - caught by
  // the verification's methodology checks, and the reason for the atom design).
  type Atom = { kind: 'code' | 'str' | 're' | 'ws'; text: string; para: boolean };
  const atoms: Atom[] = [];
  const pushWs = (para: boolean) => {
    const last = atoms[atoms.length - 1];
    if (last && last.kind === 'ws') { last.para = last.para || para; return; }
    atoms.push({ kind: 'ws', text: '', para });
  };
  let code = '';
  const flushCode = () => { if (code !== '') { atoms.push({ kind: 'code', text: code, para: false }); code = ''; } };
  let i = 0;
  let prev = ''; // previous significant character or word, for telling a regex from a division
  const regexKeywords = new Set(['return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void', 'instanceof', 'do', 'else']);
  const regexPrev = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
  while (i < src.length) {
    const c = src[i]!;
    const next = src[i + 1] ?? '';
    if (c === '/' && next === '/' && !isCss) { while (i < src.length && src[i] !== '\n') i++; pushWs(false); continue; }
    if (c === '/' && next === '*') {
      let para = false;
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n' && src[i + 1] === '\n') para = true; i++; }
      i += 2; pushWs(para); continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      flushCode();
      const quote = c;
      let text = c;
      i++;
      while (i < src.length) {
        const s = src[i]!;
        text += s; i++;
        if (s === '\\') { if (i < src.length) { text += src[i]; i++; } continue; }
        if (s === quote) break;
      }
      atoms.push({ kind: 'str', text, para: false });
      prev = quote;
      continue;
    }
    if (c === '/' && !isCss && (regexPrev.has(prev) || regexKeywords.has(prev))) {
      flushCode();
      let text = c;
      i++;
      let inClass = false;
      while (i < src.length) {
        const s = src[i]!;
        text += s; i++;
        if (s === '\\') { if (i < src.length) { text += src[i]; i++; } continue; }
        if (s === '[') inClass = true;
        else if (s === ']') inClass = false;
        else if (s === '/' && !inClass) break;
        else if (s === '\n') break;
      }
      while (i < src.length && /[a-z]/i.test(src[i]!)) { text += src[i]; i++; }
      atoms.push({ kind: 're', text, para: false });
      prev = '/';
      continue;
    }
    if (/\s/.test(c)) {
      flushCode();
      let newlines = 0;
      while (i < src.length && /\s/.test(src[i]!)) { if (src[i] === '\n') newlines++; i++; }
      pushWs(newlines >= 2);
      continue;
    }
    code += c;
    if (/[\w$]/.test(c)) {
      let word = c;
      while (i + 1 < src.length && /[\w$]/.test(src[i + 1]!)) { i++; word += src[i]; code += src[i]; }
      prev = word;
    } else prev = c;
    i++;
  }
  flushCode();
  // Emit: a whitespace atom becomes a paragraph newline where the source had a blank line, a
  // single space, or nothing - nothing when it hugs punctuation on either side, and never when
  // dropping it would fuse ++, -- or a // comment.
  const hug = new Set(['{', '}', '(', ')', '[', ']', ';', ',', ':', '=', '<', '>', '?', '&', '|', '!', '*', '%']);
  let out = '';
  for (let a = 0; a < atoms.length; a++) {
    const atom = atoms[a]!;
    if (atom.kind !== 'ws') { out += atom.text; continue; }
    if (out === '') continue;
    let nextText = '';
    for (let b = a + 1; b < atoms.length; b++) { if (atoms[b]!.kind !== 'ws') { nextText = atoms[b]!.text; break; } }
    if (nextText === '') break;
    if (atom.para) { if (!out.endsWith('\n')) out += '\n'; continue; }
    const before = out[out.length - 1]!;
    const after = nextText[0]!;
    const fuse = (before === '+' && after === '+') || (before === '-' && after === '-') || (before === '/' && after === '/');
    if (!fuse && (hug.has(before) || hug.has(after) || before === '+' || before === '-' || after === '+' || after === '-')) continue;
    out += ' ';
  }
  if (isCss) {
    out = out.replace(/;\}/g, '}');
    // Inline the :root custom properties whose literal is shorter than the var() reference, then
    // drop the definitions nothing references any more. Font stacks are longer than their names
    // and stay variables. Values here are static literals, so the substitution changes no style.
    const defs = new Map<string, string>();
    for (const m of out.matchAll(/--([a-z0-9-]+):([^;]+);/g)) defs.set(m[1]!, m[2]!);
    for (const [name, value] of defs) {
      const ref = `var(--${name})`;
      if (value.includes('var(') || value.length >= ref.length) continue;
      out = out.split(ref).join(value);
    }
    for (const name of defs.keys()) {
      if (!out.includes(`var(--${name})`)) out = out.replace(new RegExp(`--${name}:[^;]+;`, 'g'), '');
    }
    out = out.replace(/:root\{\}/, '');
  }
  return out.trim() + '\n';
}

/** Copy the dashboard, minifying the copies (see above); the sources in dashboard/ stay readable. */
function copyDashboard(from: string, to: string): void {
  if (!existsSync(from)) return;
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    if (name.endsWith('.js') || name.endsWith('.css')) {
      const min = minifyDashboardText(name, readFileSync(path, 'utf8'));
      if (name.endsWith('.js')) new Script(min, { filename: name }); // compile-check: throws on a slip
      writeFileSync(join(to, name), min);
    } else copyFileSync(path, join(to, name));
  }
}

copyDashboard(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
