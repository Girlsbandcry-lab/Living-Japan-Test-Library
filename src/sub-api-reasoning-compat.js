import { normalizeSubApiReasoningEffort } from './sub-api-config.js';

// Cache a confirmed workaround for the same endpoint, model and requested setting.
const unavailable = new Set();
const parameterName = /reasoning[_ .-]?(?:effort|summary)|\b(?:reasoning|thinking)\b(?![\s-]+(?:models?|tokens?|requests?|responses?))|thinking[_ .-]?(?:config|budget|level)|budget_tokens|output_config(?:\.effort)?/iu;
const rejection = /unsupported|not support|does(?:n't| not) support|not allowed|unrecognized|unknown|unexpected|invalid|not permitted|extra inputs are not permitted|not available|only (?:allowed|supports?|accepts?)|must be (?:one of|in)|cannot be set|不能设置|不支持|不允许|无法识别/iu;

export function reasoningOptionRejected(error) {
  for (let cause = error; cause; cause = cause.cause) {
    const status = Number(cause.status);
    if (status >= 400 && ![400, 422].includes(status)) return false;
    if (cause.code === 'unsupported_reasoning_parameter') return true;
    if (cause.param && !parameterName.test(cause.param)) return false;
    const detail = [cause.message, cause.code, cause.param].filter(Boolean).join(' ');
    if (parameterName.test(detail) && rejection.test(detail)) return true;
    if (cause === cause.cause) break;
  }
  return false;
}

export function removeReasoningOptions(body) {
  delete body.reasoning_effort;
  delete body.reasoning;
  delete body.thinking;
  if (body.output_config && typeof body.output_config === 'object') {
    delete body.output_config.effort;
    if (!Object.keys(body.output_config).length) delete body.output_config;
  }
  if (body.generationConfig && typeof body.generationConfig === 'object') delete body.generationConfig.thinkingConfig;
  return body;
}

export function reasoningEndpointKey({mode, format, model, profileId, url}, host) {
  const address = url || host?.url;
  let endpoint = '';
  if (address) {
    try { const parsed = new URL(address); endpoint = parsed.origin + parsed.pathname; } catch {}
  }
  return JSON.stringify([mode, profileId, format, host?.api, host?.model || model, endpoint]);
}

const adapterCaches = new WeakMap();

export function sendWithAdapterReasoning(adapter, options, config) {
  let cache = adapterCaches.get(adapter);
  if (!cache) { cache = new Set(); adapterCaches.set(adapter,cache); }
  const effort = normalizeSubApiReasoningEffort(config.reasoningEffort);
  return withReasoningCompatibility(reasoningEndpointKey(config),effort,options.signal, async level => {
    const value = await adapter(level === 'default' ? options : {...options,reasoningEffort:level});
    if (value?.error) {
      const problem = typeof value.error === 'object' ? value.error : value;
      const err = new Error(problem.message || String(value.error));
      throw Object.assign(err,{code:problem.code,param:problem.param,status:problem.status || value.status});
    }
    if (typeof value !== 'function') return value;
    // Some adapters start the HTTP request on the first iterator read.
    const iterator = value();
    const first = await iterator.next();
    return async function* () {
      let item = first;
      try {
        while (!item.done) { yield item.value; item = await iterator.next(); }
      } finally {
        if (!item.done) await iterator.return?.();
      }
    };
  },cache);
}

export async function withReasoningCompatibility(key, effort, signal, send, cache = unavailable) {
  if (effort === 'default') return send(effort);
  const setting = key + ':' + effort;
  if (cache.has(setting)) return send('default');
  try {
    return await send(effort);
  } catch (error) {
    if (signal?.aborted || !reasoningOptionRejected(error)) throw error;
    const reply = await send('default');
    cache.add(setting);
    return reply;
  }
}
