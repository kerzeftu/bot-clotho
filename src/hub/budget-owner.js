import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { routeIdForEvent } from '../core/conversation.js';

// No model input, endpoint or native account ID in the public breakdown.
export const budgetOwner = Symbol('verified budget owner');
const scopes = new AsyncLocalStorage();
const tag = (kind, id) => createHash('sha256').update(JSON.stringify([kind,id])).digest('hex').slice(0,24);

export function ownerForLease({ accountId, personaId, bindingRev, instanceId }) {
  return JSON.stringify({account:tag('account',accountId), persona:tag('persona',personaId),
    connection:tag('connection',instanceId),bindingRev});
}

export function withBudgetOwner(event, fn) {
  const owner = event?.[budgetOwner];
  const routeId = owner && routeIdForEvent(event);
  return scopes.run(routeId ? {owner,routeId} : null,fn);
}

export function reservationOwner(routeId) {
  const scope = scopes.getStore();
  if (!scope) return null;
  if (routeId && routeId !== scope.routeId) throw new TypeError('Budget route mismatch');
  return scope;
}
