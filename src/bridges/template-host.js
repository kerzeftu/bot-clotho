import { randomUUID } from 'node:crypto';
import { templatePartition } from '../core/conversation.js';
import { budgetOwner, ownerForLease, withBudgetOwner } from '../hub/budget-owner.js';
import { templateCatalog } from './template-catalog.js';
import { connectionSettings } from './template-config.js';
import { templateDriver } from './template-driver.js';

function requireState(ok, code) {
  if (!ok) throw new Error(code);
}
function same(row, next) {
  return next && JSON.stringify(row) === JSON.stringify(next);
}
function allowed(template, capability, scope) {
  const c = template.capabilities[capability];
  return c?.status === 'supported' && c.scopes.includes(scope);
}

// Durable identity survives a new lease; never use this key to authorize work.
export function personaPartitionFor({accountId,personaId}) {
  requireState(accountId && personaId,'OWNER_MISSING');
  return JSON.stringify([accountId,personaId]);
}

// Sessions never auto-resume from configuration. A probe is single-use and bound
// to a saved version. Connection secrets and native IDs stay inside the host.
export class TemplateHost {
  #sessions = new Map();
  #probes = new Map();
  #errors = new Map();
  #busy = new Set();
  #deps;
  constructor({ owners, getConfig, guardSend, admit, ready, fence, driver = templateDriver }) {
    this.#deps = { owners, getConfig, guardSend, admit, ready, fence, driver };
  }

  #lookup(instanceId, version) {
    const config = this.#deps.getConfig();
    const plane = config.bridges.templates;
    requireState(config.version === version,'VERSION_CONFLICT');
    requireState(plane.active && this.#deps.ready(),'PLANE_INACTIVE');
    const row = plane.connections.find(x => x.instanceId === instanceId);
    requireState(row,'INSTANCE_MISSING');
    const entry = templateCatalog(plane.imports).get(row.templateKey);
    requireState(entry?.available && entry.digest === row.digest,'DRIVER_MISSING');
    return {row,entry};
  }

  canServe(route) {
    if (!route || !['private','group'].includes(route.conversationType) || !route.conversationId) return false;
    for (const session of this.#sessions.values()) {
      const {lease,entry} = session;
      if (lease && lease.platform === route.platform && lease.namespace === route.namespace &&
          lease.nativeId === route.botAccountId && this.#live(session) &&
          allowed(entry.template,'message.send',route.conversationType)) return true;
    }
    return false;
  }

  status() {
    return this.#deps.getConfig().bridges.templates.connections.map(({instanceId}) => {
      const session = this.#sessions.get(instanceId);
      return { instanceId, state:session?.closing ? 'draining' : session?.lease ? 'online' :
        this.#busy.has(instanceId) ? 'verifying' : 'stopped', bindingRev:session?.lease?.bindingRev,
        error:this.#errors.get(instanceId) ?? null };
    });
  }

  async #stop(session) {
    if (!session) return;
    if (session.closing) return session.closing;
    session.closing = Promise.resolve().then(async () => {
      if (session.lease) {
        this.#deps.fence?.(session.lease);
        await this.#deps.owners.release(session.lease);
      }
      await session.driver.stop();
      this.#sessions.delete(session.row.instanceId);
    });
    return session.closing;
  }

  async reconcile() {
    this.#probes.clear();
    const plane = this.#deps.getConfig().bridges.templates;
    await Promise.all([...this.#sessions.values()].map(session => {
      const row = plane.connections.find(r => r.instanceId === session.row.instanceId);
      if (!plane.active || !same(session.row,row)) return this.#stop(session);
    }));
  }

  async shutdown() {
    this.#probes.clear();
    await Promise.all([...this.#sessions.values()].map(s => this.#stop(s)));
  }

  async command({instanceId,expectedVersion,action,confirmation,expectedRev}) {
    const {row,entry} = this.#lookup(instanceId,expectedVersion);
    const {owners,driver,getConfig,guardSend} = this.#deps;
    requireState(!this.#busy.has(instanceId),'INSTANCE_BUSY');
    this.#busy.add(instanceId);
    this.#errors.delete(instanceId);
    const driverId = entry.template.driver.id;
    const options = {entry,instanceId,settings:connectionSettings(entry,row),getConfig,guardSend};
    try {
      const prior = this.#sessions.get(instanceId);
      if (action === 'stop') {
        await this.#stop(prior);
        return {state:'stopped'};
      }
      requireState(!prior,'OWNER_CONFLICT');
      if (action === 'probe') {
        this.#probes.delete(instanceId);
        const probe = driver(options);
        let nativeId;
        try { nativeId = await probe.probe(); } finally { await probe.stop(); }
        const info = await owners.inspect(driverId,nativeId);
        this.#lookup(instanceId,expectedVersion);
        const token = randomUUID();
        this.#probes.set(instanceId,{nativeId,token,expectedVersion,info,expires:Date.now()+120000});
        return {...info,confirmation:token,accountHint:'***'+nativeId.slice(-2),requestedPersonaId:row.personaId};
      }
      const proof = this.#probes.get(instanceId);
      requireState(proof && proof.token === confirmation && proof.expectedVersion === expectedVersion &&
        Date.now() < proof.expires,'PROBE_REQUIRED');
      this.#probes.delete(instanceId);
      requireState(proof.info.bindingRev === expectedRev,'BINDING_CONFLICT');
      const identity = {driverId,nativeId:proof.nativeId,expectedRev,personaId:row.personaId};
      if (action === 'switch') {
        const result = await owners.switchPersona(identity);
        return {state:'stopped',bindingRev:result.binding.bindingRev};
      }
      requireState(action === 'start','ACTION_INVALID');
      const session = {row,entry};
      session.driver = driver({...options,expectedNativeId:proof.nativeId,onLost:code => {
        this.#errors.set(instanceId,code);
        this.#stop(session).catch(() => this.#errors.set(instanceId,'STOP_FAILED'));
      }});
      this.#sessions.set(instanceId,session);
      try {
        const nativeId = await session.driver.open();
        this.#lookup(instanceId,expectedVersion);
        requireState(!session.closing,'DISCONNECTED');
        const lease = await owners.acquire({...identity,instanceId,nativeId,expectedNativeId:proof.nativeId});
        if (session.closing) {
          await owners.release(lease);
          throw new Error('DISCONNECTED');
        }
        session.lease = lease;
        this.#lookup(instanceId,expectedVersion);
        session.driver.activate(event => this.#receive(session,event));
        return {state:'online',bindingRev:lease.bindingRev};
      } catch (error) {
        await this.#stop(session);
        throw error;
      }
    } catch (error) {
      const code = /^[A-Z_]{3,50}$/.test(error.message) ? error.message : 'DRIVER_FAILED';
      this.#errors.set(instanceId,code);
      throw new Error(code);
    } finally { this.#busy.delete(instanceId); }
  }

  #live(session) {
    const plane = this.#deps.getConfig().bridges.templates;
    const row = plane.connections.find(r => r.instanceId === session.row.instanceId);
    return plane.active && !session.closing && this.#deps.ready() && same(session.row,row) && this.#deps.owners.current(session.lease);
  }

  async #receive(session,event) {
    const {lease,entry:{template}} = session;
    const route = event.fact?.route;
    if (!this.#live(session) || route?.platform !== lease.platform || route.botAccountId !== lease.nativeId) return;
    const scope = route.conversationType;
    if (!allowed(template,'message.received',scope) || !['message','recall','message_sent'].includes(event.fact.kind)) return;
    // Suppress sibling robot messages before command routing, learning and chat.
    // Own echoes and recalls still go through the original receipt/governance path.
    if (event.fact.kind === 'message' && event.fact.direction === 'in' &&
        await this.#deps.owners.isPeerBot(lease,event.fact.senderId ?? event.userId)) return;
    const turn = await this.#deps.owners.turn(lease);
    if (!this.#live(session)) return;
    const fact = {...event.fact,route:{...route,namespace:lease.namespace}};
    const adapter = {
      channel:event.channel, instanceId:lease.instanceId, templateTurn:turn,
      current:() => this.#live(session),
      send:(target,reply) => this.#deps.owners.transport(turn,() => {
        const dest = target.fact?.route;
        requireState(this.#live(session) && dest?.platform === lease.platform && dest.namespace === lease.namespace &&
          dest.botAccountId === lease.nativeId && dest.conversationType === scope && dest.conversationId === route.conversationId &&
          target.scope === scope && target.conversationId === event.conversationId && target.userId === event.userId &&
          target.groupId === event.groupId,'EPOCH_STALE');
        requireState(allowed(template,'message.send',scope) && !reply?.audios?.length && !reply?.faces?.length,'CAPABILITY_UNAVAILABLE');
        if (reply?.images?.length) requireState(allowed(template,'media.image.send',scope),'CAPABILITY_UNAVAILABLE');
        return session.driver.send(target,reply);
      }),
    };
    const input = {...event,fact,route:fact.route,[budgetOwner]:ownerForLease(lease),
      [templatePartition]:personaPartitionFor(lease)};
    return withBudgetOwner(input, () => this.#deps.admit(adapter,input));
  }
}
