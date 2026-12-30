/**
 * Установка зависимостей без npm: распаковывает архивы пакетов (*.tgz из реестра npm)
 * в node_modules/<имя пакета>. Имя берётся из package.json внутри архива.
 *
 *   node tools/deps/install-offline.ts /files/pod/game/deps
 *
 * Нужен системный `tar`. Вложенные папки (например, deps/browser) не обходятся.
 * Скрипты postinstall не запускаются: пакеты с нативным кодом ставятся отдельным архивом
 * (`@rolldown/binding-linux-x64-gnu`, `lightningcss-linux-x64-gnu`).
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const dir = resolve(process.argv[2] ?? 'deps');
const root = resolve(process.argv[3] ?? '.');
const modules = join(root, 'node_modules');
mkdirSync(modules, { recursive: true });

const files = readdirSync(dir).filter((f) => f.endsWith('.tgz')).toSorted();
if (files.length === 0) {
  console.error(`В ${dir} нет архивов *.tgz`);
  process.exit(1);
}

/** Команды пакета (vite, tsc…) — ссылки в node_modules/.bin, как делает npm. */
function linkBins(name: string, bin: string | Record<string, string> | undefined): void {
  if (!bin) return;
  const map = typeof bin === 'string' ? { [name.split('/').pop() ?? name]: bin } : bin;
  const binDir = join(modules, '.bin');
  mkdirSync(binDir, { recursive: true });
  for (const [cmd, rel] of Object.entries(map)) {
    const file = join(modules, name, rel);
    const link = join(binDir, cmd);
    rmSync(link, { force: true });
    symlinkSync(relative(binDir, file), link);
    chmodSync(file, 0o755);
  }
}

for (const file of files) {
  const tmp = mkdtempSync(join(tmpdir(), 'pkg-'));
  execFileSync('tar', ['-xzf', join(dir, file), '-C', tmp]);
  // В архивах npm всё лежит в папке package/, но бывают исключения (например, @types/*).
  const top = readdirSync(tmp);
  const pkgDir = join(tmp, top.includes('package') ? 'package' : (top[0] ?? ''));
  const meta = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { name: string; version: string; bin?: string | Record<string, string> };
  const target = join(modules, meta.name);
  if (existsSync(target)) rmSync(target, { recursive: true, force: true });
  mkdirSync(join(target, '..'), { recursive: true });
  cpSync(pkgDir, target, { recursive: true });
  rmSync(tmp, { recursive: true, force: true });
  linkBins(meta.name, meta.bin);
  console.info(`${meta.name}@${meta.version}`);
}
console.info(`Установлено пакетов: ${files.length} → ${modules}`);
