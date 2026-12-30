/**
 * Сворачивание и закрытие страницы. На телефоне вкладку могут убить без предупреждения сразу
 * после ухода в фон, поэтому сохраняемся на visibilitychange → hidden (самое надёжное событие)
 * и дополнительно на pagehide и freeze. beforeunload не используем: на мобильных он ненадёжен
 * и мешает кэшу «назад/вперёд».
 */
export type HideReason = 'hidden' | 'pagehide';

export function onPageHide(fn: (reason: HideReason) => void): () => void {
  const vis = (): void => {
    if (document.visibilityState === 'hidden') fn('hidden');
  };
  const hide = (): void => fn('pagehide');
  document.addEventListener('visibilitychange', vis);
  window.addEventListener('pagehide', hide);
  document.addEventListener('freeze', hide);
  return () => {
    document.removeEventListener('visibilitychange', vis);
    window.removeEventListener('pagehide', hide);
    document.removeEventListener('freeze', hide);
  };
}
