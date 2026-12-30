/*
 * Поддельный /sdk.js Яндекс Игр для проверок в браузере без интернета (platform-check.ts).
 * Повторяет только то, чем пользуется игра (src/platform/yandex-sdk.ts), и записывает вызовы
 * в window.__ya.calls. Ведёт себя как платформа по документации sdk-events: на game_api_pause
 * сама «вызывает» stop, на game_api_resume — start, если до паузы геймплей шёл.
 *
 * Параметры в адресе страницы:
 *   ya_lang=en        — ysdk.environment.i18n.lang
 *   ya_offset=7200000 — серверное время = часы устройства + столько мс
 *   ya_ad=2000        — реклама при запуске: пауза сразу после init, снятие через столько мс
 *   ya_delay=300      — init отвечает с задержкой
 */
(function () {
  var q = new URLSearchParams(location.search);
  var offset = Number(q.get('ya_offset') || 0);
  var ad = Number(q.get('ya_ad') || 0);
  var delay = Number(q.get('ya_delay') || 0);
  var listeners = { game_api_pause: [], game_api_resume: [] };
  var active = false;
  var activeBeforePause = false;
  var paused = false;
  var ya = {
    calls: [],
    log: function (name) {
      ya.calls.push({ name: name, t: Date.now() });
    },
    fire: function (event) {
      if (event === 'game_api_pause') {
        if (paused) return;
        paused = true;
        activeBeforePause = active;
        if (active) ya.log('auto-stop');
        active = false;
      } else {
        if (!paused) return;
        paused = false;
        if (activeBeforePause) {
          active = true;
          ya.log('auto-start');
        }
      }
      ya.log(event);
      listeners[event].slice().forEach(function (fn) {
        fn();
      });
    },
  };
  window.__ya = ya;
  var sdk = {
    environment: { app: { id: 'fake' }, i18n: { lang: q.get('ya_lang') || 'ru' } },
    serverTime: function () {
      return Date.now() + offset;
    },
    features: {
      LoadingAPI: {
        ready: function () {
          ya.log('ready');
        },
      },
      GameplayAPI: {
        start: function () {
          if (active) ya.log('start-dup');
          active = true;
          ya.log('start');
        },
        stop: function () {
          if (!active) ya.log('stop-dup');
          active = false;
          ya.log('stop');
        },
      },
    },
    on: function (event, fn) {
      listeners[event].push(fn);
    },
    off: function (event, fn) {
      listeners[event] = listeners[event].filter(function (f) {
        return f !== fn;
      });
    },
  };
  window.YaGames = {
    init: function () {
      ya.log('init');
      return new Promise(function (ok) {
        setTimeout(function () {
          ok(sdk);
          if (ad > 0) {
            setTimeout(function () {
              ya.fire('game_api_pause');
            }, 0);
            setTimeout(function () {
              ya.fire('game_api_resume');
            }, ad);
          }
        }, delay);
      });
    },
  };
})();
