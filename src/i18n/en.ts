/**
 * English texts. Same keys as ru.ts (tests/i18n.test.ts checks keys and `{v}` placeholders).
 * Written with the humanizer skill (`.agents/skills/humanizer/SKILL.md`): plain words, no em dashes,
 * straight quotes. Folklore names stay Slavic where English has no word for them (Zhiva, Leshy, Perun).
 */
export const EN: Readonly<Record<string, string>> = {
  // Interface
  'ui.game.title': 'Tree of Worlds',
  'ui.loading': 'The Tree is waking up…',
  'ui.tab.tree': 'Tree',
  'ui.tab.tasks': 'Tasks',
  'ui.tab.upgrades': 'Upgrades',
  'ui.tab.roots': 'Roots',
  'ui.tab.settings': 'Settings',
  'ui.panel.upgrades': 'Upgrades',
  'ui.panel.helpers': 'Helpers',

  // Resources
  'res.zhiva.name': 'Zhiva',
  'res.skazy.name': 'Tales',
  'res.dary.name': 'Forest gifts',
  'res.kolca.name': 'Tree rings',
  'res.samocvety.name': 'Gems',

  // Tiers
  'tier.serdce.name': 'Heart of the Tree',
  'tier.svetlica.name': 'Birch-bark Chamber',
  'tier.polyana.name': "Leshy's Glade",
  'tier.zastava.name': 'Bogatyr Outpost',
  'tier.zimovye.name': 'Winter Lodge',

  // Zhiva generators
  'gen.svetlyachok.name': 'Firefly',
  'gen.svetlyachok.desc': 'Circles the Heart and brings Zhiva drop by drop.',
  'gen.rodnichok.name': 'Spring',
  'gen.rodnichok.desc': 'Living water seeps up between the roots.',
  'gen.luchik.name': "Yarilo's Ray",
  'gen.luchik.desc': 'A sunbeam caught in the leaves.',
  'gen.kolodec.name': 'Well of Living Water',
  'gen.kolodec.desc': 'The Leshy showed where to dig. The water never runs out.',

  // Domovoi and jobs
  'wrk.domovyonok.name': 'Little Domovoi',
  'job.heart.name': 'By the Heart',
  'job.heart.desc': 'They keep the Heart warm: Zhiva {v}.',
  'job.scribe.name': 'Chroniclers',
  'job.scribe.desc': 'They write tales on birch bark.',
  'job.garden.name': 'In the glade',
  'job.garden.desc': 'They help the Leshy: harvest {v}.',

  // Upgrades
  'upg.teplye_ladoni.name': 'Warm Palms',
  'upg.teplye_ladoni.desc': 'A tap gives {v} Zhiva.',
  'upg.roj.name': 'Swarm',
  'upg.roj.desc': 'Fireflies give {v} Zhiva.',
  'upg.silnye_ladoni.name': 'Strong Palms',
  'upg.silnye_ladoni.desc': 'A tap gives {v} Zhiva.',
  'upg.zvonkiy_rodnik.name': 'Ringing Spring',
  'upg.zvonkiy_rodnik.desc': 'Springs give {v} Zhiva.',
  'upg.otklik_serdca.name': 'Echo of the Heart',
  'upg.otklik_serdca.desc': 'Each tap adds {v} Zhiva per second.',
  'upg.poludenniy_luch.name': 'Noon Ray',
  'upg.poludenniy_luch.desc': 'Rays give {v} Zhiva.',
  'upg.bolshoy_roj.name': 'Great Swarm',
  'upg.bolshoy_roj.desc': 'Fireflies give {v} Zhiva.',
  'upg.luchina.name': 'Splinter Light',
  'upg.luchina.desc': 'Chroniclers write {v} tales.',
  'upg.pech.name': 'Warm Stove',
  'upg.pech.desc': 'Domovoi by the Heart warm it {v} more.',
  'upg.bodroe_serdce.name': 'Lively Heart',
  'upg.bodroe_serdce.desc': 'All Zhiva {v}.',
  'upg.glubokiy_kolodec.name': 'Deep Well',
  'upg.glubokiy_kolodec.desc': 'Wells give {v} Zhiva.',
  'upg.gryadka.name': 'New Garden Bed',
  'upg.gryadka.desc': 'One more spot to plant.',
  'upg.moh.name': 'Moss Bedding',
  'upg.moh.desc': 'Harvest {v}.',
  'upg.dar_leshego.name': "Leshy's Gift",
  'upg.dar_leshego.desc': 'All Zhiva {v}.',

  // Research
  'rsch.skaz_voda.name': 'Tale of Living Water',
  'rsch.skaz_voda.desc': 'All Zhiva {v} per level.',
  'rsch.skaz_kasanie.name': 'Ballad of the Touch',
  'rsch.skaz_kasanie.desc': 'Tap {v} per level.',
  'rsch.skaz_domovoy.name': 'Tale of the Domovoi',
  'rsch.skaz_domovoy.desc': 'Chroniclers {v} per level.',
  'rsch.skaz_svetlyachki.name': 'Tale of the Fireflies',
  'rsch.skaz_svetlyachki.desc': 'Fireflies {v} per level.',
  'rsch.skaz_son.name': 'Tale of the Long Sleep',
  'rsch.skaz_son.desc': 'The Tree keeps gathering Zhiva {v} longer while you are away.',
  'rsch.skaz_les.name': 'Tale of the Green Forest',
  'rsch.skaz_les.desc': 'Crops grow {v} faster per level.',
  'rsch.skaz_leshiy.name': 'Tale of the Leshy',
  'rsch.skaz_leshiy.desc': 'Forest gifts {v} per level.',
  'rsch.skaz_zharcvet.name': 'Tale of the Fire Flower',
  'rsch.skaz_zharcvet.desc': 'The Leshy will show where the Fire Flower grows.',

  // Crops
  'crop.zemlyanika.name': 'Wild Strawberries',
  'crop.boroviki.name': 'Porcini',
  'crop.repka.name': 'Turnip',
  'crop.zhar_cvet.name': 'Fire Flower',

  // Charms
  'charm.perun.name': 'Charm of Perun',
  'charm.perun.desc': 'Tap {v}.',
  'charm.yarilo.name': 'Charm of Yarilo',
  'charm.yarilo.desc': 'All Zhiva {v}.',
  'charm.veles.name': 'Charm of Veles',
  'charm.veles.desc': 'Tales {v}.',
  'charm.makosh.name': 'Charm of Mokosh',
  'charm.makosh.desc': 'Harvest {v}.',
};
