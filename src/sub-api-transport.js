const GENERATE_PATH = '/api/backends/chat-completions/generate';
const MODELS_PATH = '/api/backends/chat-completions/status';
const HOST_HEADERS = /^(?:host|cookie2?|set-cookie|content-length|connection|transfer-encoding|upgrade|expect|via|forwarded|origin|referer|user-agent|accept-encoding|proxy-.*|sec-.*|x-(?:csrf-token|forwarded-.*|real-ip))$/iu;

function providerHeaders(values) {
  const headers = new Headers(values);
  for (const name of headers.keys()) {
    if (HOST_HEADERS.test(name)) throw new Error(`请求头「${name}」由浏览器或酒馆管理，请移除后再试。`);
  }
  return headers;
}

function upstreamUrl(value) {
  let url;
  try { url = new URL(value); } catch {}
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('接口地址须为完整的 HTTP 或 HTTPS 地址，凭据请填在密钥栏。');
  }
  return url;
}

function hostHeaders(context) {
  const ctx = typeof context === 'function' ? context() : context;
  if (typeof ctx?.getRequestHeaders !== 'function') throw new Error('当前未连接到酒馆后端。请在酒馆内使用转发，或在预设中选择浏览器直连。');
  const provided = new Headers(ctx.getRequestHeaders());
  const headers = new Headers({'Content-Type': 'application/json'});
  if (provided.has('x-csrf-token')) headers.set('X-CSRF-Token', provided.get('x-csrf-token'));
  return headers;
}

function nativeBase(url, rawUrl, format, operation) {
  const suffix = operation === 'models' ? '/models' : '/chat/completions';
  if (operation !== 'models' && format !== 'openai_chat') return null;
  if (rawUrl !== url.href || url.search || url.pathname.includes('//') || !url.pathname.endsWith(suffix)) return null;
  const base = url.href.slice(0, -suffix.length);
  return base && !base.endsWith('/') ? base : null;
}

function nativeHeaders(headers) {
  const result = Object.fromEntries(headers);
  // ST adds its own custom-provider Authorization before merging case-sensitive keys.
  // An explicitly empty value also keeps a keyless local model independent of any saved host secret.
  result.Authorization = headers.get('authorization') || '';
  delete result.authorization;
  if (headers.has('content-type')) {
    result['Content-Type'] = headers.get('content-type');
    delete result['content-type'];
  }
  return result;
}

// LJ-R61A-TRANSPORT: choose one route before the request; errors never trigger another transport.
export async function sendSubApiHttpRequest({ request, transport = 'tavern', context, fetcher = globalThis.fetch,
  signal, operation = 'generate', format = request?.format, onRoute } = {}) {
  signal?.throwIfAborted?.();
  if (!['browser','tavern'].includes(transport)) throw new Error('副接口发送方式无法识别，请重新选择。');
  const url = upstreamUrl(request?.url);
  const method = request.method;
  const headers = providerHeaders(request.headers);
  const body = request.body == null ? undefined : JSON.stringify(request.body);
  if (transport === 'browser') {
    onRoute?.('browser');
    return fetcher(request.url, {method, headers:request.headers, body, signal, credentials:'omit', redirect:'error', referrerPolicy:'no-referrer'});
  }

  const localHeaders = hostHeaders(context);
  const base = nativeBase(url, request.url, format, operation);
  if (base) {
    const payload = {
      chat_completion_source: 'custom',
      custom_url: base,
      custom_include_headers: JSON.stringify(nativeHeaders(headers)),
    };
    if (operation === 'generate') {
      payload.messages = [];
      payload.stream = request.body?.stream === true;
      payload.custom_include_body = body;
    }
    onRoute?.(operation === 'models' ? 'tavern-models' : 'tavern-generate');
    return fetcher(operation === 'models' ? MODELS_PATH : GENERATE_PATH, {
      method: 'POST', headers:Object.fromEntries(localHeaders), body:JSON.stringify(payload), signal,
      credentials:'same-origin', redirect:'error',
    });
  }

  // ST's authenticated, optional CORS relay keeps the exact endpoint, provider body and headers.
  // The relay removes host Cookie and CSRF. Never forward a host Basic Authorization to the provider.
  const relayHeaders = new Headers(headers);
  if (!relayHeaders.has('authorization')) relayHeaders.set('Authorization', '');
  if (localHeaders.has('x-csrf-token')) relayHeaders.set('X-CSRF-Token', localHeaders.get('x-csrf-token'));
  onRoute?.('tavern-proxy');
  const res = await fetcher('/proxy/' + encodeURIComponent(request.url), {
    method, headers:Object.fromEntries(relayHeaders), body, signal, credentials:'same-origin', redirect:'error', referrerPolicy:'no-referrer',
  });
  if (res.status === 404 && /CORS proxy is disabled/iu.test(await res.clone().text())) {
    throw new Error('酒馆未启用通用转发，此端点没有发往模型。请在该预设中选择浏览器直连，或由酒馆管理员启用通用转发。');
  }
  return res;
}

export async function withSubApiDeadline({ signal, timeoutMs } = {}, operation) {
  if (signal?.aborted) throw signal.reason || new DOMException('请求已取消。','AbortError');
  const limit = Number(timeoutMs);
  if (!signal && !(limit > 0 && Number.isFinite(limit))) return operation(null);
  const controller = new AbortController();
  let rejectAbort;
  const cancelled = new Promise((_, reject) => { rejectAbort = reject; });
  const abort = reason => {
    controller.abort(reason);
    rejectAbort(reason);
  };
  const onAbort = () => abort(signal.reason || new DOMException('请求已取消。','AbortError'));
  signal?.addEventListener('abort', onAbort, {once:true});
  const timer = limit > 0 && Number.isFinite(limit)
    ? setTimeout(() => abort(new DOMException('副接口请求超时，已停止等待。','TimeoutError')), Math.min(limit,2147483647)) : null;
  try {
    const running = new Promise(resolve => resolve(operation(controller.signal)));
    return await Promise.race([running, cancelled]);
  } finally {
    if (timer !== null) clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
