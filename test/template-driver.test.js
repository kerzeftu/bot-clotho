import { EventEmitter } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { templateCatalog } from '../src/bridges/template-catalog.js';
import { templateDriver } from '../src/bridges/template-driver.js';

import { TemplateHost, personaPartitionFor } from '../src/bridges/template-host.js';
import { templatePartition, conversationKeyFor, presenceKeyFor, routeIdForEvent } from '../src/core/conversation.js';
import { understandingScopeKey } from '../src/user-understanding.js';
import { Engine } from '../src/engine.js';

test('A → B → A resumes account-specific history, memory, profiles and relationships without changing recall authority',()=>{
  const route = {platform:'onebot',namespace:'default',botAccountId:'111',conversationType:'private',conversationId:'777'};
  const event = {channel:'onebot',scope:'private',conversationId:'777',userId:'777',fact:{route}};
  const states = [event,...[['a','p',1],['a','q',2],['a','p',3],['b','p',1]].map(([accountId,personaId,bindingRev])=>({
    ...event,[templatePartition]:personaPartitionFor({accountId,personaId,bindingRev,epoch:`session-${bindingRev}`})
  }))];
  assert.throws(()=>personaPartitionFor({personaId:'p'}),/OWNER_MISSING/);
  assert.equal(new Set(states.map(routeIdForEvent)).size,1);
  const config = {identityLinks:{'onebot:777':'linked'}};
  for (const key of [conversationKeyFor,presenceKeyFor,understandingScopeKey,Engine.prototype._memoryKey,
    conversationStateKey,personStateKey,relationshipSubject]) {
    assert.equal(new Set(states.map(e=>JSON.stringify(key(e,config)))).size,4,key.name);
    assert.deepEqual(key(states[3],config),key(states[1],config),key.name);
  }
  assert.throws(()=>conversationKeyFor({...states[1],fact:null}),/verified route/);
});
import { conversationStateKey, personStateKey, relationshipSubject } from '../src/conversation-state.js';
import { mergeEvents } from '../src/message-batcher.js';

test('host-only partition survives merge without leaking into serialized messages',()=>{
  const event = {channel:'onebot',scope:'group',groupId:'g',conversationId:'g',userId:'u',text:'test'};
  const config = {identityLinks:{'onebot:u':'shared'}};
  const events = ['account1/p1','account1/p2','account2/p1'].map(owner=>mergeEvents([{...event,[templatePartition]:owner}]));
  for (const key of [conversationStateKey,personStateKey,relationshipSubject]) {
    assert.equal(new Set(events.map(e=>JSON.stringify(key(e,config)))).size,3);
    assert.deepEqual(key({...event,templatePartition:'fake'},config),key(event,config));
  }
  assert.doesNotMatch(JSON.stringify(events),/account1|account2/);
});

function fixture(slug,id,version='11',options={}) {
  const official = slug === 'qq-official';
  const socket = new EventEmitter();
  const actions = [], lost = [], events = [];
  const emit = payload => socket.emit('message',JSON.stringify(payload));
  socket.readyState = 1;
  socket.terminate = () => {socket.readyState = 3;};
  socket.send = raw => {
    const {action,echo} = JSON.parse(raw);
    actions.push(action);
    const data = ({get_status:{online:true,good:true}, get_login_info:{user_id:id},get_version_info:{protocol_version:version}})[action] ?? {message_id:'reply'};
    queueMicrotask(() => emit({echo,data,retcode:0,status:'ok'}));
  };
  const driver = templateDriver({entry:templateCatalog().get(`clotho.${slug}@1.0.0`),instanceId:slug+id,
    settings:official ? {appId:'222',appSecret:'synthetic'} : {endpoint:'ws://127.0.0.1:1234',token:'synthetic'},
    getConfig:() => ({policy:{paused:false}}),guardSend:() => true,onLost:code => lost.push(code),
    ...options,
    fetchImpl:async (url,options) => {
      if (String(url).endsWith('/users/@me')) return Response.json({id});
      assert.equal(options.redirect,'error');
      return Response.json(String(url).includes('getAppAccessToken') ? {access_token:'synthetic',expires_in:3600}
        : String(url).endsWith('/gateway') ? {url:'wss://gateway.qq.com/'} : {id:'reply'});
    },
    socketFactory:() => {
      queueMicrotask(() => {
        socket.emit('open');
        if (official) emit({op:0,t:'READY',d:{session_id:'sample',user:{id}}});
      });
      return socket;
    },
  });
  const message = (self=id) => emit(official ? {op:0,t:'C2C_MESSAGE_CREATE',d:{id:'42',content:'hi',author:{user_openid:'peer',id:'peer'}}}
    : {post_type:'message',self_id:self,message_type:'private',user_id:777,message_id:42,sender:{user_id:777},message:[{type:'text',data:{text:'hi'}}]});
  return {driver,events,actions,lost,message};
}

test('real adapters, fake transports: dual OneBot and official READY user, not application ID',async t => {
  const clients = [fixture('napcat','111'),fixture('napcat','112'),fixture('qq-official','111')];
  t.after(() => Promise.all(clients.map(c => c.driver.stop())));
  assert.deepEqual(await Promise.all(clients.map(c => c.driver.open())),['111','112','111']);
  for (const c of clients) {
    c.message();
    assert.equal(c.events.length,0);
    c.driver.activate(e => c.events.push(e));
    c.message();
    assert.equal(c.events.length,1);
    const receipt = await c.driver.send(c.events[0],{text:'hello'});
    assert.match(receipt.id ?? receipt.message_id,/reply$/);
  }
  assert.deepEqual(clients.map(c => c.events[0].fact.route.botAccountId),['111','112','111']);
  assert.equal(clients[2].events[0].fact.route.namespace,'qq-official');
  clients[0].message('113');
  assert.deepEqual(clients[0].lost,['ACCOUNT_MISMATCH']);
  assert.equal(clients[0].events.length,1);
});

test('host confirms each probe once, fences stale routes and dispatches both drivers',async t => {
  const connections = ['napcat','qq-official'].map(instanceId => {
    const templateKey = `clotho.${instanceId}@1.0.0`;
    return {instanceId,templateKey,digest:templateCatalog().get(templateKey).digest,personaId:instanceId,
      settings:instanceId==='napcat'?{endpoint:'ws://127.0.0.1:1234'}:{appId:'222'},secret:'synthetic'};
  });
  const config = {version:1,policy:{paused:false},bridges:{templates:{active:true,imports:[],connections}}};
  const clients = {}, events = [];
  let sibling = false;
  const host = new TemplateHost({getConfig:()=>config,ready:()=>true,guardSend:()=>true,
    admit:(adapter,event)=>events.push({adapter,event}),
    driver:options => (clients[options.instanceId] = fixture(options.instanceId,'111','11',options)).driver,
    owners:{isPeerBot:(_,id)=>sibling && String(id)==='777',inspect:()=>({bindingRev:1}),acquire:args=>({...args,accountId:`account-${args.instanceId}`,platform:args.instanceId==='napcat'?'onebot':'qq',namespace:'bound'}),
      current:()=>true,turn:lease=>({lease}),transport:async (_,execute)=>execute(),release:()=>{}}});
  t.after(()=>host.shutdown());
  for (const {instanceId} of connections) {
    const cmd = {instanceId,expectedVersion:1};
    const {confirmation} = await host.command({...cmd,action:'probe'});
    const start = {...cmd,confirmation,expectedRev:1,action:'start'};
    await host.command(start);
    if (instanceId === 'napcat') {
      sibling = true;
      clients[instanceId].message();
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(events.length,0);
      sibling = false;
    }
    clients[instanceId].message();
    await new Promise(resolve=>setImmediate(resolve));
    const {adapter,event} = events.at(-1);
    assert.equal(adapter.templateTurn.lease.personaId,instanceId);
    assert.equal(event.fact.route.namespace,'bound');
    assert.equal(host.canServe(event.fact.route),true);
    for (const key of ['namespace','botAccountId','platform','conversationType']) {
      assert.equal(host.canServe({...event.fact.route,[key]:'wrong'}),false);
    }
    await adapter.send(event,{text:'hi'});
    await assert.rejects(adapter.send({...event,userId:'other'},{text:'hi'}),/EPOCH_STALE/);
    await host.command({...cmd,action:'stop'});
    assert.equal(host.canServe(event.fact.route),false);
    await assert.rejects(adapter.send(event,{text:'hi'}),/EPOCH_STALE/);
    await assert.rejects(host.command(start),/PROBE_REQUIRED/);
  }
});

test('never downgrade SnowCat protocol silently',async t => {
  const c = fixture('snowcat-v11','444','12');
  t.after(() => c.driver.stop());
  await assert.rejects(c.driver.open(),/PROTOCOL_UNVERIFIED/);
  assert.deepEqual(c.actions,['get_status','get_login_info','get_version_info']);
});
