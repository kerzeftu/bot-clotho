import { randomUUID } from 'node:crypto';

function check(condition, code) {
  if (!condition) throw new Error(code);
}
function unwrap(result) {
  check(result?.ok, result?.code ?? 'OWNER_FAILED');
  return result.value;
}

// Driver handshake only. Template names, namespace and incoming event IDs are not identity evidence.
export function verifiedSubject(driverId, nativeId) {
  check(typeof nativeId === 'string', 'ACCOUNT_MISMATCH');
  if (driverId === 'onebot11') {
    check(/^[1-9]\d{0,19}$/.test(nativeId), 'ACCOUNT_MISMATCH');
    return { platform:'onebot', namespace:'default', nativeId };
  }
  check(driverId === 'qq-official', 'DRIVER_MISSING');
  check(/^[a-zA-Z0-9_-]{1,128}$/.test(nativeId), 'ACCOUNT_MISMATCH');
  return { platform:'qq', namespace:'qq-official', nativeId };
}

// One coordinator per host. Persist bindings, never restore live leases from disk.
export class TemplateOwners {
  #accounts;
  #runtime;
  #snapshots;
  #active = new Map();
  #instances = new Map();
  #tail = Promise.resolve();

  constructor({ accountService, personaRuntime, snapshotService }) {
    this.#accounts = accountService;
    this.#runtime = personaRuntime;
    this.#snapshots = snapshotService;
  }

  #serialize(change) {
    const next = this.#tail.then(change);
    this.#tail = next.catch(() => {});
    return next;
  }

  async #existing(subject) {
    const rows = unwrap(await this.#accounts.listAccounts()).filter(a =>
      a.platform === subject.platform && a.nativeId === subject.nativeId &&
      (subject.platform === 'onebot' || a.namespace === 'qq-official'));
    check(rows.length <= 1, 'ACCOUNT_AMBIGUOUS');
    return rows[0];
  }

  async isPeerBot(lease, senderId) {
    // Official QQ OpenIDs are scoped to the application. A matching string in
    // another application is not proof of the same sender.
    if (lease.platform !== 'onebot' || !senderId || senderId === lease.nativeId) return false;
    return Boolean(await this.#existing({platform:'onebot', nativeId:String(senderId)}));
  }

  async #binding(accountId) {
    const result = await this.#accounts.getCurrentBinding(accountId);
    return result.code === 'BINDING_REQUIRED' ? null : unwrap(result);
  }

  async inspect(driverId, nativeId) {
    const account = await this.#existing(verifiedSubject(driverId,nativeId));
    if (!account) return { bindingRev:0, personaId:null, owner:null };
    const current = await this.#binding(account.accountId);
    return { bindingRev:current?.bindingRev ?? 0, personaId:current?.personaId ?? null,
      owner:this.#active.get(account.accountId)?.lease.instanceId ?? null };
  }

  async #published(personaId) {
    check(typeof personaId === 'string' && personaId.trim(), 'PERSONA_UNAVAILABLE');
    const result = await this.#snapshots.current(personaId);
    check(result.ok, 'PERSONA_UNAVAILABLE');
  }

  switchPersona({ driverId, nativeId, expectedRev, personaId }) {
    return this.#serialize(async () => {
      const account = await this.#existing(verifiedSubject(driverId,nativeId));
      check(account && expectedRev > 0, 'BINDING_CONFLICT');
      check(!this.#active.has(account.accountId), 'OWNER_CONFLICT');
      await this.#published(personaId);
      return unwrap(await this.#accounts.switchBinding(account.accountId,expectedRev,personaId));
    });
  }

  acquire({ driverId, nativeId, expectedNativeId, instanceId, personaId, expectedRev }) {
    return this.#serialize(async () => {
      const subject = verifiedSubject(driverId,nativeId);
      check(nativeId === expectedNativeId, 'ACCOUNT_MISMATCH');
      check(typeof instanceId === 'string' && instanceId.trim() && !this.#instances.has(instanceId), 'OWNER_CONFLICT');
      await this.#published(personaId);
      const account = await this.#existing(subject) ?? unwrap(await this.#accounts.registerAccount(subject));
      const { accountId, platform, namespace } = account;
      check(!this.#active.has(accountId), 'OWNER_CONFLICT');
      let binding = await this.#binding(accountId);
      if (!binding && expectedRev === 0) {
        binding = unwrap(await this.#accounts.switchBinding(accountId,0,personaId)).binding;
      } else {
        check(binding?.personaId === personaId && binding.bindingRev === expectedRev, 'BINDING_CONFLICT');
      }
      const lease = Object.freeze({ accountId, platform, namespace, nativeId, instanceId, personaId,
        bindingRev:binding.bindingRev, epoch:randomUUID() });
      await this.#resolve(lease);
      unwrap(await this.#accounts.setConnectionInstance(accountId,instanceId));
      const row = { lease, closing:false, pending:new Set() };
      this.#active.set(accountId,row);
      this.#instances.set(instanceId,row);
      return lease;
    });
  }

  async #resolve(lease, packageRev) {
    const result = unwrap(await this.#runtime.resolve({ accountId:lease.accountId, purpose:'chat',
      pinned:{ personaId:lease.personaId, bindingRev:lease.bindingRev, packageRev } }));
    check(result.bindingActive && result.personaSource === 'account-binding', 'PERSONA_UNAVAILABLE');
    return result;
  }

  current(lease) {
    const row = this.#active.get(lease?.accountId);
    return Boolean(row && row.lease === lease && !row.closing);
  }

  async turn(lease, packageRev) {
    check(this.current(lease), 'EPOCH_STALE');
    const resolved = await this.#resolve(lease,packageRev);
    check(this.current(lease), 'EPOCH_STALE');
    return Object.freeze({ lease, packageRev:resolved.packageRev, snapshot:resolved.snapshot });
  }

  // No await between the final lease check and registering a transport. A close drains
  // already-started sends, but never authorizes queued actions under a new lease.
  async transport(turn, execute) {
    const { lease, packageRev } = turn;
    await this.turn(lease,packageRev);
    check(this.current(lease), 'EPOCH_STALE');
    const row = this.#active.get(lease.accountId);
    const pending = Promise.withResolvers();
    row.pending.add(pending.promise);
    try { return await execute(); }
    finally { pending.resolve(); row.pending.delete(pending.promise); }
  }

  async release(lease) {
    const row = this.#active.get(lease?.accountId);
    if (!row || row.lease !== lease) return;
    row.closing = true;
    await Promise.all(row.pending);
    return this.#serialize(async () => {
      if (this.#active.get(lease.accountId) !== row) return;
      unwrap(await this.#accounts.setConnectionInstance(lease.accountId,null));
      this.#active.delete(lease.accountId);
      this.#instances.delete(lease.instanceId);
    });
  }
}
