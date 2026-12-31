/**
 * Проверка текстов игры на «машинный» стиль — помощник к навыкам очеловечивания (AGENTS.md, «Тексты»).
 *
 *   node tools/texts/lint-texts.ts [ru|en] [--all]
 *
 * ru — скрипт навыка humanizer-ru (`.agents/skills/humanizer-ru/scripts/lint_style.py`, нужен python3).
 * en — короткий список признаков из навыка humanizer (`.agents/skills/humanizer/SKILL.md`):
 *      слова-штампы (§12), длинное тире (§8), кавычки-«ёлочки» по-английски (§21), «not X but Y» (§1).
 *
 * Проверка не заменяет навык: она ловит очевидное, а переписывает текст агент по SKILL.md.
 * Код выхода 1 — есть жёсткие признаки (в ru: не «мягкие» по мнению навыка). Мягкие только печатаются;
 * `--all` печатает и метрики навыка по всей таблице (для одиночных строк они мало что значат).
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { EN } from '../../src/i18n/en.ts';
import { RU } from '../../src/i18n/ru.ts';

interface Hit {
  key: string;
  text: string;
  rule: string;
  hint: string;
  soft: boolean;
}

const RU_LINT = resolve('.agents/skills/humanizer-ru/scripts/lint_style.py');

/** Каждую строку таблицы — отдельным абзацем; номер строки файла → ключ. */
function asText(table: Readonly<Record<string, string>>): { text: string; keyAt: (line: number) => string } {
  const keys = Object.keys(table);
  const lines: string[] = [];
  const owner: string[] = [];
  for (const k of keys) {
    for (const l of table[k]!.split('\n')) {
      lines.push(l);
      owner.push(k);
    }
    lines.push('');
    owner.push(k);
  }
  return { text: lines.join('\n'), keyAt: (line) => owner[line - 1] ?? '?' };
}

function lintRu(all: boolean): Hit[] {
  if (!existsSync(RU_LINT)) throw new Error(`нет ${RU_LINT}`);
  const { text, keyAt } = asText(RU);
  const r = spawnSync('python3', [RU_LINT, '--json', '-'], { input: text, encoding: 'utf8' });
  if (r.error) {
    console.warn(`ru: python3 не запустился (${r.error.message}) — проверку пропускаю`);
    return [];
  }
  const rep = JSON.parse(r.stdout) as {
    hits: { name: string; hint: string; soft: boolean; examples: { text: string; line: number }[] }[];
    metrics: Record<string, { name: string; value: number; limit: number; over: boolean }>;
    verdict?: string;
  };
  if (all) {
    for (const m of Object.values(rep.metrics)) console.info(`  метрика ${m.over ? '⚠' : '·'} ${m.name}: ${m.value} (порог ${m.limit})`);
  }
  return rep.hits.flatMap((h) =>
    h.examples.map((e) => ({ key: keyAt(e.line), text: e.text, rule: h.name, hint: h.hint, soft: h.soft })),
  );
}

const EN_WORDS = [
  'additionally', 'crucial', 'delve', 'enduring', 'intricate', 'landscape', 'meaningful', 'pivotal',
  'quietly', 'robust', 'showcase', 'tapestry', 'testament', 'underscore', 'vibrant', 'seamless',
  'embark', 'unleash', 'elevate', 'realm', 'boasts', 'nestled',
];

function lintEn(): Hit[] {
  const hits: Hit[] = [];
  for (const [key, s] of Object.entries(EN)) {
    const add = (text: string, rule: string, hint: string, soft = false) => hits.push({ key, text, rule, hint, soft });
    for (const w of EN_WORDS) {
      const m = new RegExp(`\\b${w}\\w*`, 'i').exec(s);
      if (m) add(m[0], 'Stock AI word (§12)', 'Say the plain thing');
    }
    if (s.includes('—')) add('—', 'Em dash (§8)', 'Use a comma, colon or full stop');
    if (/[«»“”]/.test(s)) add(s.match(/[«»“”]/)![0], 'Curly or Russian quotes (§21)', 'Use straight quotes "…"');
    const nx = /\bnot (just |only |merely )?[\w' ]{1,30},? but\b/i.exec(s);
    if (nx) add(nx[0], 'Not X but Y (§1)', 'State Y directly', true);
  }
  return hits;
}

const args = process.argv.slice(2);
const all = args.includes('--all');
const langs = args.filter((a) => a === 'ru' || a === 'en');
let hard = 0;
for (const lang of langs.length ? langs : ['ru', 'en']) {
  const hits = lang === 'ru' ? lintRu(all) : lintEn();
  const n = lang === 'ru' ? Object.keys(RU).length : Object.keys(EN).length;
  console.info(`${lang}: ${n} строк, замечаний ${hits.length} (жёстких ${hits.filter((h) => !h.soft).length})`);
  for (const h of hits) console.info(`  ${h.soft ? '·' : '✖'} ${h.key}: «${h.text}» — ${h.rule}. ${h.hint}`);
  hard += hits.filter((h) => !h.soft).length;
}
if (hard > 0) process.exit(1);
