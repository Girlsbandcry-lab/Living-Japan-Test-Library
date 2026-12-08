const titles = {extraBody:'附加请求参数', excludeBody:'排除请求参数', extraHeaders:'附加请求头'};
const invalidKeys = new Set(['__proto__', 'constructor', 'prototype']);
const hostHeaders = new Set(['accept', 'accept-charset', 'accept-encoding', 'access-control-request-headers',
  'access-control-request-method', 'connection', 'content-length', 'content-type', 'cookie', 'cookie2',
  'date', 'expect', 'forwarded', 'host', 'keep-alive', 'origin', 'referer', 'set-cookie', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'user-agent', 'via', 'x-csrf-token', 'x-forwarded-for', 'x-forwarded-host',
  'x-forwarded-proto', 'x-http-method', 'x-http-method-override', 'x-method-override',
  'authorization','x-api-key','x-goog-api-key','anthropic-version','anthropic-dangerous-direct-browser-access']);
const cleanName = key => String(key).toLowerCase().replace(/[-_\s]/g, '');
export function isSecretField(key) {
  return /(?:authorization|apikey|apitoken|authkey|accesskey|authtoken|accesstoken|refreshtoken|privatekey|password|passwd|credential|secret|bearertoken|sessiontoken|securitytoken|signingkey|secretkey)s?$/.test(cleanName(key)) ||
    /^(?:key|token|secret|secretid|auth|authentication|cookie|setcookie|csrf|csrftoken|signature|sig)$/.test(cleanName(key)) ||
    /^x[-_](?:.*[-_])?(?:key|token|secret|auth|signature)$/i.test(key);
}
const secretValue = value => typeof value === 'string' && /^(?:(?:Bearer|Basic)\s+\S|sk-[A-Za-z0-9_-]{12,}|AIza[\w-]{24,})/i.test(value.trim());
export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const safeKey = key => !invalidKeys.has(key);
const permittedHeader = key => !hostHeaders.has(key.toLowerCase()) && !/^(?:proxy-|sec-|access-control-)/i.test(key);

function fieldError(field, line=1, column=1, message='格式有误，请检查缩进、引号和分隔符。') {
  const error = new Error(titles[field] + '第 ' + line + ' 行，第 ' + column + ' 列：' + message);
  return Object.assign(error, {field, line, column});
}
function location(source, index) {
  const lines = source.slice(0, Math.max(index,0)).split('\n');
  return [lines.length, lines.at(-1).length + 1];
}
function keyLine(source, key) {
  const index = source.split('\n').findIndex(line => line.includes(key));
  return Math.max(1, index + 1);
}
function hostYaml() {
  if (globalThis.SillyTavern?.libs?.yaml) return globalThis.SillyTavern.libs.yaml;
  try { return globalThis.parent?.SillyTavern?.libs?.yaml; } catch { return undefined; }
}
function parsedValue(source, field, yaml) {
  if (!source || typeof source !== 'string') return source || null;
  if (!source.trim()) return null;
  if (field === 'excludeBody' && !/[\n:[\]{}"'#]/.test(source) && !source.trimStart().startsWith('- ')) return source;
  let jsonError;
  try { return JSON.parse(source); } catch (error) { jsonError = error; }
  if (!yaml?.parseDocument) {
    const match = /position (\d+)/i.exec(jsonError.message);
    const [line, col] = location(source, match ? Number(match[1]) : source.length);
    throw fieldError(field, line, col, '请检查 JSON；YAML 格式需在酒馆中解析。');
  }
  const doc = yaml.parseDocument(source, {schema:'core', uniqueKeys:true});
  if (doc.errors.length || doc.warnings?.length) {
    const issue = doc.errors[0] || doc.warnings[0];
    const [line, col] = location(source, issue.pos?.[0] || 0);
    throw fieldError(field, line, col);
  }
  try { return doc.toJS(); } catch { throw fieldError(field); }
}
export function cleanBody(value, keepCredentials=false, ancestors=new Set()) {
  if (!keepCredentials && secretValue(value)) return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (ancestors.has(value)) throw new Error('不支持循环引用。');
  ancestors.add(value);
  const result = Array.isArray(value) ? [] : {};
  for (const [key, child] of Object.entries(value)) {
    if (!safeKey(key) || (!keepCredentials && isSecretField(key))) continue;
    const cleaned = cleanBody(child,keepCredentials,ancestors);
    if (cleaned !== undefined) {
      if (Array.isArray(result)) result.push(cleaned);
      else result[key] = cleaned;
    }
  }
  ancestors.delete(value);
  return result;
}
function itemLocation(source,index,yaml) {
  const item=yaml?.parseDocument(source).contents?.items?.[index];
  if (item?.range) return location(source,item.range[0]);
  let depth=0,quoted=false,escaped=false,position=0,start=false;
  for (let offset=0;offset<source.length;offset++) {
    const ch=source[offset];
    if (start && !/\s/.test(ch)) {
      if (position===index) return location(source,offset);
      start=false;
    }
    if (quoted) {
      if (escaped) escaped=false;
      else if (ch==='\\') escaped=true;
      else if (ch==='"') quoted=false;
    } else if (ch==='"') quoted=true;
    else if (ch==='[' || ch==='{') { depth++; if (depth===1) start=true; }
    else if (ch===']' || ch==='}') depth--;
    else if (ch===',' && depth===1) { position++;start=true; }
  }
  return [1,1];
}
function exclusions(value, source,yaml) {
  if (value === null) return [];
  const entries = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，]/) : null;
  if (!entries) throw fieldError('excludeBody', 1, 1, '请填写键名列表或用逗号分隔的键名。');
  return [...new Set(entries.map((item,index) => {
    if (typeof item !== 'string' || !item.trim() || !item.trim().split('.').every(key => /^[^\s.,，[\]{}]+$/.test(key) && safeKey(key))) {
      const [line,col]=Array.isArray(value)?itemLocation(source,index,yaml):[keyLine(source,String(item)),1];
      throw fieldError('excludeBody', line, col, '请填写键名，嵌套键之间用点连接。');
    }
    return item.trim();
  }))];
}
export function cleanExtraHeaders(value, source='') {
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (!safeKey(key) || !permittedHeader(key)) continue;
    if (!/^[!#$%&'*+\-.^_A-Za-z0-9|~]+$/.test(key) || !['string','boolean','number'].includes(typeof item) ||
        /[\0-\x08\x0a-\x1f\x7f]/.test(String(item))) {
      throw fieldError('extraHeaders', keyLine(source,key), 1, '请填写合法的请求头名称和单行值。');
    }
    result[key] = String(item);
  }
  return result;
}
// Round61A: 三栏统一解析，运行与可分享配置使用同一套字段过滤。
export function parseAdvancedFields(fields={}, yaml=hostYaml()) {
  const result = {};
  for (const field of Object.keys(titles)) {
    const source = fields[field] ?? '';
    const value = parsedValue(source, field, yaml);
    const text = typeof source === 'string' ? source : '';
    if (field === 'excludeBody') result[field] = exclusions(value, text,yaml);
    else if (value === null) result[field] = {};
    else if (!isRecord(value)) throw fieldError(field, 1, 1, '本栏需要键和值组成的对象。');
    else if (field === 'extraHeaders') result[field] = cleanExtraHeaders(value, text);
    else {
      try { result[field] = cleanBody(value,true); } catch { throw fieldError(field, 1, 1, '不支持循环引用。'); }
    }
  }
  return result;
}
