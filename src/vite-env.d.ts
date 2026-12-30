/// <reference types="vite/client" />

/** true в режиме разработки, false в сборке для Яндекс Игр. Подставляется Vite (vite.config.ts). */
declare const __DEV__: boolean;

/** 'yandex' в сборке для Яндекс Игр, 'mock' в разработке. Подставляется Vite (vite.config.ts). */
declare const __PLATFORM__: 'yandex' | 'mock';
