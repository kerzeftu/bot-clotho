import WebSocket from 'ws';
import { OneBotAdapter } from '../adapters/onebot.js';
import { QQAdapter } from '../adapters/qq.js';
import { verifiedSubject } from './template-owners.js';

export function checkDriverSettings(entry, settings) {
  if (!entry?.available) throw new Error('DRIVER_MISSING');
  const fields = entry.template.fields;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings) ||
      Object.keys(settings).some(k => !fields.some(f => f.key === k))) throw new Error('FIELD_INVALID');
  for (const field of fields) {
    const v = settings[field.key];
    if (!field.required && v === undefined) continue;
    if (field.type === 'integer') {
      if (!Number.isSafeInteger(v) || v < field.min || v > field.max) throw new Error('FIELD_INVALID');
    } else if (typeof v !== 'string' || !v.trim() || v.length > 2048 || /[\s\p{Cc}]/u.test(v)) {
      throw new Error('FIELD_INVALID');
    }
  }
  if (entry.template.driver.id === 'onebot11') {
    if (!/^ws:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}(?:\/[a-zA-Z0-9_/-]*)?$/.test(settings.endpoint)
        || !URL.canParse(settings.endpoint)) throw new Error('ENDPOINT_DENIED');
  } else if (!/^\d{1,32}$/.test(settings.appId)) throw new Error('FIELD_INVALID');
}

// The host alone supplies socket/fetch factories. Each adapter is single-session;
// a disconnect requires a fresh verification and lease, never silent reconnect.
export function templateDriver({ entry, settings, instanceId, expectedNativeId, getConfig, guardSend,
  onLost, socketFactory = (url, options) => new WebSocket(url, options), fetchImpl = globalThis.fetch }) {
  checkDriverSettings(entry,settings);
  const driverId = entry.template.driver.id;
  const timeout = settings.timeoutMs ?? 10000;
  const handshake = Promise.withResolvers();
  let adapter, observed, receive, timer, closed = false, opened = false;
  function lost(code) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    handshake.reject(new Error(code));
    onLost?.(code);
  }
  function verified(id) {
    if (closed) return;
    try { verifiedSubject(driverId,id); } catch { return lost('ACCOUNT_MISMATCH'); }
    if (expectedNativeId && expectedNativeId !== id) return lost('ACCOUNT_MISMATCH');
    observed = id;
    clearTimeout(timer);
    handshake.resolve(id);
  }
  const common = {
    logger:{},
    guardSend: async (...args) => {
      if (closed || !receive || typeof guardSend !== 'function') return false;
      const decision = await guardSend(...args);
      return !closed && (decision === true || decision?.allowed === true);
    },
    socketFactory(url,options) {
      if (closed) throw new Error('DISCONNECTED');
      if (driverId === 'qq-official' && !/^wss:\/\/[a-z0-9.-]+\.qq\.com(?:\/|$)/i.test(url)) throw new Error('ENDPOINT_DENIED');
      return socketFactory(url,{...options,followRedirects:false});
    },
  };
  if (driverId === 'qq-official') {
    adapter = new QQAdapter({ ...common, templateSession:{verified,lost},
      getConfig:() => ({policy:getConfig().policy, qq:{enabled:true, appId:settings.appId,secret:settings.appSecret,timeoutMs:timeout}}),
      fetch:(url,options) => fetchImpl(url,{...options,redirect:'error'}),
    });
  } else {
    adapter = new OneBotAdapter({ ...common, getConfig, instanceId, moduleId:'onebot11',
      profile:{interactionCapabilities:() => ({}), allowsAction:() => false, capabilities:() => ({})},
      instanceConfig:{ enabled:true, transport:{url:settings.endpoint,token:settings.token}, timeoutMs:timeout,
        maxReconnectAttempts:0, verification:{required:true,expectedAccountId:expectedNativeId || null} },
      guardAction:action => !closed && (['get_status','get_login_info','get_version_info'].includes(action)
        || (Boolean(receive) && ['send_private_msg','send_group_msg'].includes(action))),
      onStateChange({state}) {
        if (state === 'ready') {
          const id = adapter.observedAccountId;
          adapter.call('get_version_info').then(info => {
            if (!/^11(?:\.\d+)*$/.test(String(info?.protocol_version ?? ''))) return lost('PROTOCOL_UNVERIFIED');
            verified(id);
          },() => lost('PROTOCOL_UNVERIFIED'));
        } else if (state === 'account-mismatch') lost('ACCOUNT_MISMATCH');
        else if (state === 'account-in-use') lost('OWNER_CONFLICT');
        else if (['disconnected','reconnecting','fatal','account-offline','account-unhealthy','account-verification-failed'].includes(state)) lost('DISCONNECTED');
      },
    });
  }
  return {
    async probe() {
      if (driverId !== 'qq-official') return this.open();
      const id = await adapter.probeBotId();
      verifiedSubject(driverId,id);
      return id;
    },
    open() {
      if (opened || closed) throw new Error('EPOCH_STALE');
      opened = true;
      timer = setTimeout(() => lost('VERIFY_TIMEOUT'),timeout);
      adapter.start(event => {
        if (closed || !receive || !observed) return;
        if (event.fact?.route?.botAccountId !== observed) return lost('ACCOUNT_MISMATCH');
        return receive(event);
      }).catch(() => lost('VERIFY_FAILED'));
      return handshake.promise;
    },
    activate(callback) {
      if (closed || !observed || receive || typeof callback !== 'function') throw new Error('EPOCH_STALE');
      receive = callback;
    },
    send(event,reply) {
      if (closed || !receive || event.fact?.route?.botAccountId !== observed) throw new Error('EPOCH_STALE');
      return adapter.send(event,reply);
    },
    async stop() {
      if (opened && !closed) handshake.reject(new Error('STOPPED'));
      closed = true;
      clearTimeout(timer);
      await adapter.stop();
    },
  };
}
