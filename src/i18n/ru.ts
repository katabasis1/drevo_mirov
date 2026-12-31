/**
 * Русские тексты. Ключи: `<вид>.<id>.name` и `<вид>.<id>.desc` (см. textKey в src/content).
 * В описаниях `{v}` — значение эффекта, интерфейс подставляет его в нужном виде (×2, +25 %, +1 ч).
 * Английский — en.ts с теми же ключами (S2.9). Новый объект в данных без текста здесь не пройдёт тест content.test.ts.
 */
export const RU: Readonly<Record<string, string>> = {
  // Интерфейс
  'ui.game.title': 'Древо миров',
  'ui.loading': 'Древо просыпается…',
  'ui.tab.tree': 'Древо',
  'ui.tab.tasks': 'Задания',
  'ui.tab.upgrades': 'Улучшения',
  'ui.tab.roots': 'Корни',
  'ui.tab.settings': 'Настройки',
  'ui.panel.upgrades': 'Улучшения',
  'ui.panel.helpers': 'Помощники',
  'ui.level': 'ур. {n}',
  'ui.buy.x1': '×1',
  'ui.buy.x10': '×10',
  'ui.buy.max': 'МАКС',
  'ui.buy.bought': 'Куплено',
  'ui.nomoney': 'Не хватает: {res}',
  'ui.soon': 'Этот раздел скоро откроется',
  'ui.rate': '{v}/с',

  // Ресурсы
  'res.zhiva.name': 'Жива',
  'res.skazy.name': 'Сказы',
  'res.dary.name': 'Дары леса',
  'res.kolca.name': 'Годовые кольца',
  'res.samocvety.name': 'Самоцветы',

  // Ярусы
  'tier.serdce.name': 'Сердце Древа',
  'tier.svetlica.name': 'Берестяная светлица',
  'tier.polyana.name': 'Лешья поляна',
  'tier.zastava.name': 'Богатырская застава',
  'tier.zimovye.name': 'Зимовье',

  // Генераторы Живы
  'gen.svetlyachok.name': 'Светлячок',
  'gen.svetlyachok.desc': 'Кружит у Сердца и приносит Живу по капле.',
  'gen.rodnichok.name': 'Родничок',
  'gen.rodnichok.desc': 'Живая вода пробивается меж корней.',
  'gen.luchik.name': 'Ярилин лучик',
  'gen.luchik.desc': 'Солнечный луч, пойманный в листве.',
  'gen.kolodec.name': 'Колодец живой воды',
  'gen.kolodec.desc': 'Леший показал, где копать. Вода в нём не кончается.',

  // Домовята и работы
  'wrk.domovyonok.name': 'Домовёнок',
  'job.heart.name': 'У Сердца',
  'job.heart.desc': 'Греют Сердце: Жива {v}.',
  'job.scribe.name': 'Летописцы',
  'job.scribe.desc': 'Записывают сказы на бересте.',
  'job.garden.name': 'На поляне',
  'job.garden.desc': 'Помогают Лешему: урожай {v}.',

  // Улучшения
  'upg.teplye_ladoni.name': 'Тёплые ладони',
  'upg.teplye_ladoni.desc': 'Касание даёт {v} Живы.',
  'upg.roj.name': 'Рой',
  'upg.roj.desc': 'Светлячки дают {v} Живы.',
  'upg.silnye_ladoni.name': 'Сильные ладони',
  'upg.silnye_ladoni.desc': 'Касание даёт {v} Живы.',
  'upg.zvonkiy_rodnik.name': 'Звонкий родник',
  'upg.zvonkiy_rodnik.desc': 'Родники дают {v} Живы.',
  'upg.otklik_serdca.name': 'Отклик Сердца',
  'upg.otklik_serdca.desc': 'Каждое касание добавляет {v} Живы в секунду.',
  'upg.poludenniy_luch.name': 'Полуденный луч',
  'upg.poludenniy_luch.desc': 'Лучики дают {v} Живы.',
  'upg.bolshoy_roj.name': 'Большой рой',
  'upg.bolshoy_roj.desc': 'Светлячки дают {v} Живы.',
  'upg.luchina.name': 'Лучина',
  'upg.luchina.desc': 'Летописцы пишут {v} сказов.',
  'upg.pech.name': 'Тёплая печь',
  'upg.pech.desc': 'Домовята у Сердца греют {v} сильнее.',
  'upg.bodroe_serdce.name': 'Бодрое Сердце',
  'upg.bodroe_serdce.desc': 'Вся Жива {v}.',
  'upg.glubokiy_kolodec.name': 'Глубокий колодец',
  'upg.glubokiy_kolodec.desc': 'Колодцы дают {v} Живы.',
  'upg.gryadka.name': 'Новая грядка',
  'upg.gryadka.desc': 'Ещё одно место для посадки.',
  'upg.moh.name': 'Мшистая подстилка',
  'upg.moh.desc': 'Урожай {v}.',
  'upg.dar_leshego.name': 'Дар Лешего',
  'upg.dar_leshego.desc': 'Вся Жива {v}.',

  // Исследования
  'rsch.skaz_voda.name': 'Сказ о живой воде',
  'rsch.skaz_voda.desc': 'Вся Жива {v} за уровень.',
  'rsch.skaz_kasanie.name': 'Былина о касании',
  'rsch.skaz_kasanie.desc': 'Касание {v} за уровень.',
  'rsch.skaz_domovoy.name': 'Сказ о домовом',
  'rsch.skaz_domovoy.desc': 'Летописцы {v} за уровень.',
  'rsch.skaz_svetlyachki.name': 'Сказ о светлячках',
  'rsch.skaz_svetlyachki.desc': 'Светлячки {v} за уровень.',
  'rsch.skaz_son.name': 'Сказ о долгом сне',
  'rsch.skaz_son.desc': 'Древо копит Живу без вас на {v} дольше.',
  'rsch.skaz_les.name': 'Сказ о зелёном лесе',
  'rsch.skaz_les.desc': 'Посадки зреют {v} быстрее за уровень.',
  'rsch.skaz_leshiy.name': 'Сказ о Лешем',
  'rsch.skaz_leshiy.desc': 'Дары леса {v} за уровень.',
  'rsch.skaz_zharcvet.name': 'Сказ о Жар-цвете',
  'rsch.skaz_zharcvet.desc': 'Леший откроет, где растёт Жар-цвет.',

  // Посадки
  'crop.zemlyanika.name': 'Земляника',
  'crop.boroviki.name': 'Боровики',
  'crop.repka.name': 'Репка',
  'crop.zhar_cvet.name': 'Жар-цвет',

  // Обереги
  'charm.perun.name': 'Оберег Перуна',
  'charm.perun.desc': 'Касание {v}.',
  'charm.yarilo.name': 'Оберег Ярилы',
  'charm.yarilo.desc': 'Вся Жива {v}.',
  'charm.veles.name': 'Оберег Велеса',
  'charm.veles.desc': 'Сказы {v}.',
  'charm.makosh.name': 'Оберег Макоши',
  'charm.makosh.desc': 'Урожай {v}.',
};
