import { SUB_API_FORMATS } from '../src/sub-api-config.js';
import { parseAdvancedFields } from '../src/sub-api-options.js';

const escape = value => String(value ?? '').replace(/[&<>"']/gu, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
const advancedFields = { extraBody: '附加主体参数', excludeBody: '排除主体参数', extraHeaders: '附加请求标头' };

export function validatePresetEditor(draft, root) {
  let error;
  if (draft.mode !== 'st_main') {
    try { parseAdvancedFields(draft); } catch (err) { error = err; }
  }
  for (const key of Object.keys(advancedFields)) {
    const input = root?.querySelector('[data-subapi-field="' + key + '"]');
    const hint = root?.querySelector('[data-subapi-error="' + key + '"]');
    input?.setAttribute('aria-invalid', String(key === error?.field));
    if (hint) hint.textContent = key === error?.field ? error.message : '';
  }
  return error;
}

export function presetEditorHtml({draft, profiles, modelPicker}) {
  const field = (title, control) => '<label class="lj-api-field"><span>' + title + '</span>' + control + '</label>';
  const attr = key => ' data-subapi-field="' + key + '"';
  const input = (key, title, type='text', extra='') => field(title, '<input type="' + type + '"' + attr(key) + ' value="' + escape(draft[key]) + '" ' + extra + '>');
  const select = (key, title, entries) => field(title, '<select' + attr(key) + '>' + entries.map(([id, label]) =>
    '<option value="' + escape(id) + '"' + (draft[key] === id ? ' selected' : '') + '>' + escape(label) + '</option>').join('') + '</select>');
  const check = (key, title) => '<label class="lj-api-check"><input type="checkbox"' + attr(key) +
    (draft[key] ? ' checked' : '') + '>' + title + '</label>';
  const grid = (...html) => '<div class="lj-api-config-grid">' + html.join('') + '</div>';
  const custom = draft.mode === 'custom_direct';
  const named = draft.mode === 'st_profile';
  const providerOptions = custom || (named && profiles.some(p => p.id === draft.profileId && p.api === 'custom'));
  const modeFields = [input('name', '预设名称'), select('mode','连接方式',[
    ['st_main','酒馆主 API'],['custom_direct','自定义'],['st_profile','酒馆预设（Connection Profiles）']])];
  if (named) modeFields.push(select('profileId','酒馆连接方案', [
    ['', '（未挂载，请选择有效的酒馆预设）'],
    ...(draft.profileId && !profiles.some(p => p.id === draft.profileId) ? [[draft.profileId, '（原预设暂不可用，请重新选择）']] : []),
    ...profiles.map(p => [p.id, p.rawName || p.name])]));
  if (custom) modeFields.push(select('format','接口协议', Object.entries(SUB_API_FORMATS)),
    input('url','接口地址','text','placeholder="基础地址，或在完整端点末尾加 #"'),
    input('apiKey','接口密钥（仅本机）','password','autocomplete="off"'), modelPicker);
  const basics = [input('timeoutSec','请求超时（秒）','number','min="1" max="86400"'),
    input('maxTokens','最大回复长度（Token）','number','min="64" step="1"'),
    select('promptPostprocess','提示词后处理',[['default','默认（不额外改写）'],['merge','合并相同角色连续的发言'],['strict','严格（强制轮流、用户先说）']]),
    input('temperature','温度','number','min="0" max="2" step="0.01"' + (draft.sendTemperature ? '' : ' disabled')),
    providerOptions ? select('reasoningEffort','思维强度',[['low','低'],['medium','中'],['high','高'],['none','不发送']])
      : '<div class="lj-api-field"><span>思维强度</span><span>由酒馆连接管理</span></div>'];
  const controls = (custom ? check('viaTavern','通过酒馆渠道发送') : '') +
    check('stream','流式输出') + check('sendTemperature','发送温度');
  const hint = custom ? '<small>' + (draft.viaTavern
    ? '通过酒馆后端发送。部分协议需要酒馆启用通用转发。'
    : '浏览器会把请求和接口密钥直接发送到该地址，需要对方允许跨域。') + '</small>' : '';
  const area = ([key,title]) => field(title, '<textarea rows="3" spellcheck="false"' + attr(key) +
    ' aria-describedby="lj-subapi-error-' + key + '">' + escape(draft[key]) + '</textarea>' +
    '<small role="status" id="lj-subapi-error-' + key + '" data-subapi-error="' + key + '"></small>');
  const advanced = '<details class="lj-api-advanced"><summary>高级参数 · YAML / JSON</summary>' +
    '<p>自定义直连与酒馆转发均应用三栏。酒馆连接方案仅自定义 OpenAI 类型支持，官方固定接口忽略附加主体参数。附加标头只存本机。</p>' +
    grid(...Object.entries(advancedFields).map(area)) + '</details>';
  const claudeHint = custom && draft.format === 'claude_messages' && draft.reasoningEffort !== 'none'
    ? '<small>部分 Claude 模型启用思考时只接受默认温度，可取消「发送温度」。</small>' : '';
  return grid(...modeFields) + '<div class="lj-api-checks">' + controls + '</div>' + hint + grid(...basics) + claudeHint +
    (custom || named ? advanced : '');
}
