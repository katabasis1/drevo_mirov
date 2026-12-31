/**
 * Упаковка проекта.
 *   node tools/pack.ts src     → out/drevo-mirov-src.zip     (исходники без node_modules, dist, out, .git, art/, game/)
 *   node tools/pack.ts yandex  → out/drevo-mirov-yandex.zip  (содержимое dist/, index.html в корне архива)
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createZip, type ZipEntry } from './zip.ts';

const ROOT = process.cwd();
const SKIP = new Set(['node_modules', 'dist', 'out', '.git', '.vite', '.DS_Store']);
// Только в корне проекта: art/ (картинки-исходники, ~30 МБ) лежит в поде в art/ и в GitHub,
// game/ — старая копия архива из пода. В архив исходников они не идут, иначе каждый снимок
// весит 32 МБ вместо 3.
const SKIP_ROOT = new Set(['art', 'game']);

function walk(dir: string, base: string, out: ZipEntry[]): void {
  for (const name of readdirSync(dir).toSorted()) {
    if (SKIP.has(name) || (dir === base && SKIP_ROOT.has(name))) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, base, out);
    else out.push({ name: relative(base, full).split(sep).join('/'), data: readFileSync(full), mtime: st.mtime });
  }
}

function packSrc(): string {
  const entries: ZipEntry[] = [];
  walk(ROOT, ROOT, entries);
  const prefixed = entries.map((e) => ({ ...e, name: `drevo-mirov/${e.name}` }));
  return write('drevo-mirov-src.zip', prefixed);
}

function packYandex(): string {
  const dist = join(ROOT, 'dist');
  const entries: ZipEntry[] = [];
  walk(dist, dist, entries);
  if (!entries.some((e) => e.name === 'index.html')) throw new Error('В dist/ нет index.html: сначала npm run build');
  const bad = entries.filter((e) => !/^[A-Za-z0-9._\-/]+$/.test(e.name));
  if (bad.length > 0) throw new Error('Имена файлов должны быть латиницей без пробелов: ' + bad.map((e) => e.name).join(', '));
  return write('drevo-mirov-yandex.zip', entries);
}

function write(fileName: string, entries: ZipEntry[]): string {
  mkdirSync(join(ROOT, 'out'), { recursive: true });
  const target = join(ROOT, 'out', fileName);
  const zip = createZip(entries);
  writeFileSync(target, zip);
  console.info(`${fileName}: ${entries.length} файлов, ${(zip.length / 1024).toFixed(1)} КБ`);
  return target;
}

const mode = process.argv[2];
if (mode === 'src') packSrc();
else if (mode === 'yandex') packYandex();
else {
  console.error('Использование: node tools/pack.ts src | yandex');
  process.exit(1);
}
