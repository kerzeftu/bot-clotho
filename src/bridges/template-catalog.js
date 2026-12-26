import { createHash } from 'node:crypto';
import schema from '../../docs/bridge-templates/bridge-template-v1.schema.json' with { type: 'json' };
import { CAPABILITY_NAMES, EVENT_KINDS } from './contract-v1/constants.js';

function requireValid(ok, code = 'TEMPLATE_INVALID') {
  if (!ok) throw new Error(code);
}

// Check decoded keys before JSON.parse discards duplicates. JSON.parse handles grammar.
function decode(input) {
  requireValid(typeof input === 'string' || input instanceof Uint8Array);
  requireValid(Buffer.byteLength(input) <= 131072, 'TEMPLATE_SIZE');
  let text;
  try {
    text = typeof input === 'string' ? input : new TextDecoder('utf8', { fatal: true }).decode(input);
  } catch { throw new Error('TEMPLATE_ENCODING'); }
  const stack = [];
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/gu)) {
    if (token === '{' || token === '[') {
      requireValid(stack.push(new Set()) <= 12);
    } else if (token === '}' || token === ']') stack.pop();
    else {
      const key = token.endsWith(':');
      let value;
      try { value = JSON.parse(key ? token.slice(0, -1) : token); }
      catch { throw new Error('TEMPLATE_JSON'); }
      requireValid(value.isWellFormed() && !/[\p{Cc}\p{Cf}\uFFFD]/u.test(value));
      if (key) {
        const keys = stack.at(-1);
        requireValid(keys && !keys.has(value) && !['__proto__','constructor','prototype'].includes(value));
        keys.add(value);
      }
    }
  }
  try { return JSON.parse(text); } catch { throw new Error('TEMPLATE_JSON'); }
}

// Only the fixed, shipped schema is interpreted. No external references or input patterns.
function matches(s, v) {
  if (s.$ref) return matches(schema.$defs[s.$ref.split('/').at(-1)], v);
  if ('const' in s && s.const !== v) return false;
  if (s.enum && !s.enum.includes(v)) return false;
  if (s.oneOf && s.oneOf.filter(x => matches(x,v)).length !== 1) return false;
  if (s.anyOf && !s.anyOf.some(x => matches(x,v))) return false;
  if (s.allOf && !s.allOf.every(x => matches(x,v))) return false;
  if (s.not && matches(s.not,v)) return false;
  if (s.if && !matches(matches(s.if,v) ? s.then : s.else,v)) return false;
  if (s.type === 'integer') return Number.isSafeInteger(v) && !(v < s.minimum || v > s.maximum);
  if (s.type === 'array' || 'minItems' in s || 'maxItems' in s) {
    return Array.isArray(v) && !(v.length < s.minItems || v.length > s.maxItems)
      && (!s.uniqueItems || new Set(v).size === v.length) && (!s.items || v.every(x => matches(s.items,x)));
  }
  if (s.type === 'object' || s.required || s.properties) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    if (s.required?.some(k => !Object.hasOwn(v,k))) return false;
    const keys = Object.keys(v);
    if (keys.length < s.minProperties || keys.length > s.maxProperties) return false;
    return keys.every(k => {
      if (s.propertyNames && !matches(s.propertyNames,k)) return false;
      const rule = Object.hasOwn(s.properties ?? {},k) ? s.properties[k] : s.additionalProperties;
      return rule === undefined || (rule !== false && matches(rule,v[k]));
    });
  }
  if (s.type && typeof v !== s.type) return false;
  if (typeof v === 'string') return !([...v].length < s.minLength || [...v].length > s.maxLength)
    && (!s.pattern || new RegExp(s.pattern,'u').test(v));
  return true;
}

const standard = [
  { key:'endpoint', type:'endpoint', label:'本机 WebSocket 地址', required:true },
  { key:'token', type:'secret', label:'访问令牌', required:true },
  { key:'timeoutMs', type:'integer', label:'超时（毫秒）', required:false, min:1000, max:60000 },
];
const official = [
  { key:'appId', type:'identifier', label:'应用 ID', required:true },
  { key:'appSecret', type:'secret', label:'应用密钥', required:true },
];
const text = ['message.received','message.send','message.reply'];
const image = [...text,'media.image.receive','media.image.send'];
const profiles = new Map([
  ['onebot11', { profile:'standard-array', transport:'forward-ws', auth:'bearer', fields:standard, supports:image }],
  ['qq-official', { profile:'gateway-text', transport:'managed-session', auth:'app-credentials', fields:official, supports:text }],
]);
const vocabulary = new Set([...CAPABILITY_NAMES,...EVENT_KINDS]);
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k,canonical(value[k])]));
  return value;
}
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function inspect(input, builtin) {
  const template = decode(input);
  requireValid(matches(schema,template));
  const { id, driver, fields, capabilities, media } = template;
  requireValid(builtin || !id.startsWith('clotho.'), 'TEMPLATE_RESERVED');
  requireValid(new Set(fields.map(f => f.key)).size === fields.length);
  requireValid(fields.every(f => !(f.min > f.max) && !/cookie/i.test(f.key)));
  requireValid(Object.keys(template.extensions ?? {}).every(k => !/cookie|password|secret|token|credential|api-?key/i.test(k)));
  requireValid(Object.keys(capabilities).every(k => vocabulary.has(k)));
  if (capabilities['media.image.send']?.status === 'supported') requireValid(media);
  const p = profiles.get(driver.id);
  if (p) {
    requireValid(template.platform === 'qq' && driver.profile === p.profile && driver.transport === p.transport && driver.auth === p.auth);
    requireValid(fields.every(f => p.fields.some(g => f.key === g.key && f.type === g.type && f.required === g.required
      && !(f.min < g.min || f.max > g.max))) && p.fields.every(g => !g.required || fields.some(f => f.key === g.key)));
    for (const [k,c] of Object.entries(capabilities)) {
      if (c.status === 'supported') requireValid(p.supports.includes(k) && c.scopes.every(x => ['private','group'].includes(x)));
    }
    if (media) requireValid(driver.id === 'onebot11' && media.imageEncoding === 'base64-uri');
  }
  const digest = createHash('sha256').update(JSON.stringify(canonical(template))).digest('hex');
  const available = Boolean(p && (!driver.minVersion || driver.minVersion === '1.0.0' || driver.minVersion.startsWith('0.')));
  return freeze({ template, digest, builtin, available, verification:'structure-only' });
}
export function previewTemplate(input) { return inspect(input,false); }

export const builtinTemplates = Object.freeze([
  ['napcat','NapCat'], ['icqq-onebot','icqq-onebot'], ['llbot','LuckyLilliaBot'], ['lagrange','Lagrange'],
  ['snowcat-v11','SnowCatQQ · 仅显式开启 v11 兼容模式'], ['snowcat-v12','SnowCatQQ · OneBot 12','onebot12'],
  ['qq-official','QQ 官方 Bot · 文本','qq-official'],
].map(([slug,name,id='onebot11']) => {
  const { fields, supports, ...profile } = profiles.get(id) ?? {
    fields:[], supports:[], profile:'standard', transport:'forward-ws', auth:'bearer',
  };
  return inspect(JSON.stringify({
    kind:'clotho.bridge', schemaVersion:1, id:`clotho.${slug}`, version:'1.0.0', name, platform:'qq',
    driver:{ id, apiVersion:1, ...profile }, fields,
    capabilities:supports.length ? Object.fromEntries(supports.map(k => [k,{status:'supported',scopes:['private','group']}]))
      : {'message.received':{status:'unknown',scopes:[]}},
    ...(id === 'onebot11' ? {media:{imageEncoding:'base64-uri', mimeTypes:['image/jpeg','image/png','image/webp','image/gif'], animation:'unknown'}} : {}),
  }),true);
}));

export function templateCatalog(imports = []) {
  requireValid(Array.isArray(imports) && imports.length <= 32);
  const catalog = new Map();
  for (const entry of [...builtinTemplates,...imports.map(previewTemplate)]) {
    const key = `${entry.template.id}@${entry.template.version}`;
    requireValid(!catalog.has(key) || catalog.get(key).digest === entry.digest,'TEMPLATE_VERSION_CONFLICT');
    catalog.set(key,entry);
  }
  return catalog;
}
