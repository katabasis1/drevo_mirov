/**
 * Быстрое сохранение в под (Computer): одна команда, ~1 с.
 *
 *   node tools/save-pod.ts <шаг> "что сделано"
 *   npm run save -- S3.1.c "kit-check 20/20"
 *
 * 1. Пакует исходники (как `pack:src`) и перезаписывает `game/drevo-mirov-src.zip` в поде
 *    на месте (через усечение файла, а не удаление: ссылки на файл не ломаются).
 * 2. Кладёт тот же архив снимком `game/snapshots/drevo-mirov-src_<шаг>.zip`.
 * 3. Дописывает строку в `game/SAVES.log`: время, шаг, размер, заметка.
 *
 * Журнал прогресса (документ) эта команда не трогает: «Передачу» обновляют инструментами
 * документов. Но код больше не живёт только во временной папке Computer, которую могут
 * в любой момент стереть вместе с часами работы.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const POD = process.env['DREVO_POD'] ?? '/files/pod/game';
const step = process.argv[2];
const note = process.argv.slice(3).join(' ');
if (!step || !/^[A-Za-z0-9.\-_]+$/.test(step)) {
  console.error('Использование: node tools/save-pod.ts <шаг, например S3.1.c> "что сделано"');
  process.exit(1);
}
if (!existsSync(POD)) {
  console.error(`Нет папки пода ${POD}: сохранять некуда (задайте DREVO_POD)`);
  process.exit(1);
}

execFileSync(process.execPath, [join('tools', 'pack.ts'), 'src'], { stdio: 'inherit' });
const zip = readFileSync(join('out', 'drevo-mirov-src.zip'));
mkdirSync(join(POD, 'snapshots'), { recursive: true });
// writeFileSync с флагом 'w' усекает существующий файл, а не создаёт новый: objectId сохраняется.
writeFileSync(join(POD, 'drevo-mirov-src.zip'), zip);
writeFileSync(join(POD, 'snapshots', `drevo-mirov-src_${step}.zip`), zip);
const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
appendFileSync(join(POD, 'SAVES.log'), `${stamp} UTC\t${step}\t${(zip.length / 1024).toFixed(0)} КБ\t${note}\n`);
console.info(`Сохранено в под: ${step} (${(zip.length / 1024).toFixed(0)} КБ)${note ? ` — ${note}` : ''}`);
