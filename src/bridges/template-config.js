import { templateCatalog } from './template-catalog.js';
import { checkDriverSettings } from './template-driver.js';

function valid(ok, reason = '连接设置不完整') {
  if (!ok) throw new TypeError(`bridges.templates: ${reason}`);
}
function record(value, keys) {
  valid(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key)));
}
function text(value, limit) {
  return typeof value === 'string' && value.length > 0 && value.length <= limit && value.trim() === value && !/[\p{Cc}\p{Cf}]/u.test(value);
}

export function connectionSettings(entry, row) {
  return entry.template.driver.id === 'onebot11'
    ? { ...row.settings, token:row.secret }
    : { ...row.settings, appSecret:row.secret };
}

export function validateTemplateConfig(config) {
  const plane = config.bridges.templates;
  if (plane === undefined) return;
  record(plane,['active','imports','connections']);
  valid(typeof plane.active === 'boolean' && Array.isArray(plane.imports) && plane.imports.every(x => typeof x === 'string'));
  valid(Array.isArray(plane.connections) && plane.connections.length <= 32);
  if (plane.active) {
    valid(!config.qq.enabled && !config.onebot.enabled && config.bridges.controlPlane === 'legacy' &&
      !config.bridges.instances.some(i => i.enabled),'切换前必须先停用旧 QQ、OneBot、managed 实例并退出模块控制面');
  }
  try {
    const catalog = templateCatalog(plane.imports);
    const seen = new Set();
    for (const row of plane.connections) {
      record(row,['instanceId','label','templateKey','digest','personaId','settings','secret']);
      valid(text(row.instanceId,64) && /^[a-z][a-z0-9_-]*$/.test(row.instanceId) && !seen.has(row.instanceId),'连接 ID 无效或重复');
      seen.add(row.instanceId);
      valid(text(row.label,80) && text(row.personaId,128),'请填写别名并选择已发布人格');
      const entry = catalog.get(row.templateKey);
      valid(entry && row.digest === entry.digest,'模板不存在或版本摘要不匹配');
      record(row.settings,entry.template.driver.id === 'onebot11' ? ['endpoint','timeoutMs'] : ['appId']);
      checkDriverSettings(entry,connectionSettings(entry,row));
    }
  } catch (error) {
    if (error instanceof TypeError && error.message.startsWith('bridges.templates:')) throw error;
    valid(false,/^(?:TEMPLATE_[A-Z_]+|FIELD_INVALID|DRIVER_MISSING|ENDPOINT_DENIED)$/.test(error.message) ? error.message : '模板校验失败');
  }
}

// A blank credential may refer only to the same connection, driver version and destination.
export function reconcileTemplateConfig(candidate, previous) {
  const plane = candidate.bridges?.templates;
  const old = previous.bridges?.templates;
  if (!old) return;
  valid(plane && Array.isArray(plane.connections) && Array.isArray(plane.imports));
  const prior = new Map(old.connections.map(row => [row.instanceId,row]));
  for (const row of plane.connections) {
    valid(row && typeof row === 'object');
    const before = prior.get(row.instanceId);
    if (before && !row.secret && row.templateKey === before.templateKey && row.digest === before.digest &&
        row.settings?.endpoint === before.settings.endpoint && row.settings?.appId === before.settings.appId) {
      row.secret = before.secret;
    }
  }
  const catalog = templateCatalog(old.imports);
  let next;
  try { next = templateCatalog(plane.imports); }
  catch { valid(false,'模板版本冲突或格式错误'); }
  for (const [key,entry] of catalog) {
    if (entry.builtin) continue;
    valid(!next.has(key) || next.get(key).digest === entry.digest,'不能覆盖已发布模板版本');
    if (!next.has(key)) valid(!old.connections.some(row => row.templateKey === key),'请先保存连接迁移，再卸载旧版');
  }
}
