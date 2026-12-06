export const text = { type: 'string' };
export const label = { type: 'string', pattern: '\\S' };
export const identifier = { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]*$' };
export const shortId = { type: 'string', pattern: '^[0-9A-Z]{5}$' };
export const boolean = { type: 'boolean' };
export const list = (items) => ({ type: 'array', items });
export const record = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

export function inspect(value, schema, path, errors) {
  const issue = (message) => errors.push({ path, message });
  if (Object.hasOwn(schema, 'const') && value !== schema.const) return issue('应为 ' + schema.const);
  if (schema.enum && !schema.enum.includes(value)) return issue('可填 ' + schema.enum.join('、'));
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (
    schema.type &&
    ![schema.type].flat().some((type) => type === kind || (type === 'integer' && Number.isSafeInteger(value)))
  )
    return issue('类型应为 ' + [schema.type].flat().join(' 或 '));
  if (kind === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) issue('内容为空或格式错误');
  if (kind === 'number' && (!Number.isFinite(value) || value < schema.minimum || value > schema.maximum))
    issue('数值超出范围');
  if (kind === 'array') value.forEach((item, i) => inspect(item, schema.items, path + '[' + i + ']', errors));
  if (kind === 'object' && !schema.properties && typeof schema.additionalProperties === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (schema.propertyNames) inspect(key, schema.propertyNames, path + '.' + key, errors);
      inspect(item, schema.additionalProperties, path + '.' + key, errors);
    }
  }
  if (kind === 'object' && schema.properties) {
    for (const key of schema.required)
      if (!Object.hasOwn(value, key)) errors.push({ path: path + '.' + key, message: '缺少必填字段' });
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties, key))
        errors.push({ path: path + '.' + key, message: '该字段不属于作者文件' });
      else inspect(item, schema.properties[key], path + '.' + key, errors);
    }
  }
}
