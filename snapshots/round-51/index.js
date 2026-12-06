// LJ-EXT-ENTRY: one deferred extension owner, with a separately loaded work surface.
import { startLivingJapan } from './src/bootstrap.js';
import { watchNativeExtensionUpdate } from './src/native-extension-update.js';

export { onLivingJapanHostUpdated } from './src/native-extension-update.js';

function start() {
  const baseUrl = new URL('./', import.meta.url);
  const nativeUpdate = watchNativeExtensionUpdate({ document, window, baseUrl,
    checkUnsaved: ask => globalThis.LivingJapanBridge?.canLeave(ask) ?? true });
  return startLivingJapan({ baseUrl, onDestroy: nativeUpdate.destroy }).catch(error => {
    console.error('[Living Japan] 启动失败', error);
    const retry = document.createElement('button');
    retry.type = 'button'; retry.id = 'living-japan-retry';
    retry.textContent = 'Living Japan · 重新打开';
    retry.title = error.message;
    retry.addEventListener('click', () => { retry.remove(); globalThis.LivingJapanReady = start(); }, {once:true});
    document.body.append(retry);
    throw error;
  });
}
// A native bulk update may import the hook of a disabled extension.
if (!globalThis.LivingJapanReady) {
  const id = 'third-party/' + decodeURIComponent(new URL('./', import.meta.url).pathname.split('/').filter(Boolean).at(-1));
  if (!globalThis.SillyTavern?.getContext?.()?.extensionSettings?.disabledExtensions?.includes(id)) globalThis.LivingJapanReady = start();
}
