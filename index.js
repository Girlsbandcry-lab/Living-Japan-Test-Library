// LJ-EXT-ENTRY: one deferred extension owner, with a separately loaded work surface.
import { startLivingJapan } from './src/bootstrap.js';
import { watchNativeExtensionUpdate } from './src/native-extension-update.js';

export { onLivingJapanHostUpdated } from './src/native-extension-update.js';

// HD-DESK-OPTIONAL · 仅日常本体的横版需要入口，工程里的临时本体不再挂一层。
function watchAuthorDesk(ready) {
  let disposed = false, dispose, loading;
  const host = globalThis.SillyTavern?.getContext?.();
  const appReady = host?.eventTypes?.APP_READY;
  function stop() {
    disposed=true;
    if (appReady) host.eventSource?.off?.(appReady,listen);
    document.removeEventListener('load',onFrame,true);
    dispose?.();
  }
  async function mount() {
    if (disposed || loading || globalThis.huodianStudio || document.getElementById('hd-workshop')) return;
    loading=true;
    try {
      const {installDesk}=await import('./ui/workshop/index.js');
      if (!disposed) dispose=installDesk();
      document.removeEventListener('load',onFrame,true);
    } catch (error) {
      loading=false;
      console.error('[活点地图] 批量制作台入口未加载',error);
    }
  }
  function onFrame(event) {
    if(event.target?.matches?.('#living-japan-shell iframe[data-layout=desktop]'))void mount();
  }
  function listen() {
    if (appReady) host.eventSource?.off?.(appReady,listen);
    if (disposed || globalThis.LivingJapanBridge?.phoneLayoutOnly ||
        globalThis.huodianStudio || document.getElementById('hd-workshop')) return;
    document.addEventListener('load',onFrame,true);
    if (document.querySelector('#living-japan-shell iframe[data-layout=desktop]') ||
        sessionStorage.getItem('hd-workshop:active')) void mount();
  }
  ready.then(()=>{
    if (disposed) return;
    // 酒馆加载完扩展再挂入口，给已启用的独立版留出注册时间。
    if (appReady && host.eventSource?.on) host.eventSource.on(appReady,listen);
    else listen();
  }).catch(()=>{});
  return stop;
}

function start() {
  const baseUrl = new URL('./', import.meta.url);
  const nativeUpdate = watchNativeExtensionUpdate({ document, window, baseUrl,
    checkUnsaved: ask => globalThis.LivingJapanBridge?.canLeave(ask) ?? true });
  let stopDesk;
  const ready = startLivingJapan({baseUrl,onDestroy(){stopDesk?.();nativeUpdate.destroy();}}).catch(error => {
    console.error('[活点地图] 启动失败', error);
    const retry = document.createElement('button');
    retry.type = 'button'; retry.id = 'living-japan-retry';
    retry.textContent = '活点地图 · 重新打开';
    retry.title = error.message;
    retry.addEventListener('click', () => { retry.remove(); globalThis.LivingJapanReady = start(); }, {once:true});
    document.body.append(retry);
    throw error;
  });
  stopDesk=watchAuthorDesk(ready);
  return ready;
}
// A native bulk update may import the hook of a disabled extension.
if (!globalThis.LivingJapanReady) {
  const id = 'third-party/' + decodeURIComponent(new URL('./', import.meta.url).pathname.split('/').filter(Boolean).at(-1));
  if (!globalThis.SillyTavern?.getContext?.()?.extensionSettings?.disabledExtensions?.includes(id)) globalThis.LivingJapanReady = start();
}
