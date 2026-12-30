# src/platform

Всё, что связывает игру с внешним миром: Яндекс Games SDK v2 (S2.7), браузерное хранилище и события страницы. Остальной код обращается к платформе только через интерфейс `Platform` (`types.ts`) и часы `now()` (`clock.ts`).

| Файл | Что делает | Браузер? |
| --- | --- | --- |
| `types.ts` | Интерфейс `Platform`, `PlatformStatus`, причины остановки | нет |
| `lang.ts` | Язык платформы → `ru` / `en` (`resolveLang`) | нет |
| `gameplay.ts` | `GameplayTracker`: когда звать `GameplayAPI.start/stop` без повторов, с учётом пауз платформы | нет |
| `clock.ts` | Часы игры: источник — `ysdk.serverTime()`, при сбое — устройство со сдвигом | нет |
| `mock.ts` | `MockPlatform` — заглушка для разработки и тестов (имитирует рекламу при запуске и паузы) | нет |
| `yandex-sdk.ts` | Типы используемой части SDK | — |
| `yandex.ts` | `YandexPlatform` и загрузка `/sdk.js` | да |
| `index.ts` | `createPlatform()`: Яндекс в релизе (с откатом на заглушку), заглушка в разработке | да |
| `browser-storage.ts`, `lifecycle.ts` | localStorage и уход со страницы (S2.5) | да |

Документация Яндекса, по которой написан код: `yandex.ru/dev/games/doc/ru/sdk/` — `sdk-about`, `sdk-gameready`, `sdk-events`, `sdk-environment`, `sdk-server-time`. У каждой страницы есть версия в Markdown (добавить `.md` к адресу) — так её удобнее читать агенту.
