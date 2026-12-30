/**
 * Прогон темпа ярусов 1–3 (S2.4.c).
 *   node tools/balance/pace.ts            — все профили, сводка и сверка с целями плана
 *   node tools/balance/pace.ts normal -v  — один профиль и лента покупок
 */
import { PACE_TARGETS, PROFILES, runPace, type MilestoneId } from './bot.ts';

const args = process.argv.slice(2);
const verbose = args.includes('-v');
const names = args.filter((a) => !a.startsWith('-')) as (keyof typeof PROFILES)[];
const list = names.length > 0 ? names : (Object.keys(PROFILES) as (keyof typeof PROFILES)[]);

const mmss = (s: number | undefined) =>
  s === undefined ? '—' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const EXTRA: readonly [MilestoneId, string][] = [
  ['first_upgrade', 'Первое улучшение'],
  ['gen:rodnichok', 'Первый родничок'],
  ['gen:luchik', 'Первый Ярилин лучик'],
  ['first_worker', 'Первый домовёнок'],
  ['first_research', 'Первое исследование'],
  ['first_harvest', 'Первый урожай'],
  ['gen:kolodec', 'Первый колодец'],
];

let failed = 0;
for (const id of list) {
  const p = PROFILES[id];
  if (!p) {
    console.error(`нет профиля ${id}; есть: ${Object.keys(PROFILES).join(', ')}`);
    process.exit(2);
  }
  const started = performance.now();
  const r = runPace(p, { log: verbose });
  const ms = Math.round(performance.now() - started);
  console.info(`\n## ${p.title}  (прогон ${ms} мс)`);
  for (const tgt of PACE_TARGETS) {
    const t = r.milestones[tgt.id];
    const inRange = t !== undefined && t >= tgt.min && t <= tgt.max;
    if (id === 'normal' && !inRange) failed++;
    const mark = id === 'normal' ? (inRange ? 'OK ' : 'XX ') : '   ';
    console.info(`${mark}${tgt.title.padEnd(34)} ${mmss(t).padStart(6)}   цель ${mmss(tgt.min)}–${mmss(tgt.max)}`);
  }
  for (const [mid, title] of EXTRA) console.info(`   ${title.padEnd(34)} ${mmss(r.milestones[mid]).padStart(6)}`);
  const lv = r.state.levels;
  console.info(
    `   итог: светлячки ${lv.svetlyachok ?? 0}, роднички ${lv.rodnichok ?? 0}, лучики ${lv.luchik ?? 0}, ` +
      `колодцы ${lv.kolodec ?? 0}, домовята ${lv.domovyonok ?? 0} ${JSON.stringify(r.state.assign)}, касаний ${r.state.stats.taps ?? 0}`,
  );
  if (verbose) for (const e of r.events) console.info(`   ${mmss(e.t).padStart(6)}  ${e.what}`);
}
if (list.includes('normal')) {
  console.info(failed === 0 ? '\nОбычный игрок укладывается во все цели.' : `\nОбычный игрок: мимо целей — ${failed}.`);
}
