import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { mkdtemp,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig,saveConfig,publicConfig } from '../src/config.js';
import { templateCatalog } from '../src/bridges/template-catalog.js';
import example from '../docs/bridge-templates/example.qq-onebot11.bridge.json' with {type:'json'};

test('template CAS: no preselection, duplicate template, write-only destination-bound secret, no legacy overlap',async t => {
  const dir = await mkdtemp(join(tmpdir(),'bridge-config-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const initial = await loadConfig(dir);
  assert.deepEqual(initial.bridges.templates,{active:false,imports:[],connections:[]});
  const imports = [JSON.stringify(example)];
  const templateKey = 'example.qq-onebot11@1.0.0';
  const {digest} = templateCatalog(imports).get(templateKey);
  const connections = ['alpha','beta'].map((id,i) => ({instanceId:id,label:id,templateKey,digest,personaId:'persona-'+id,
    settings:{endpoint:`ws://127.0.0.1:${3001+i}`},secret:'synthetic-'+id}));
  const save = (templates,expectedVersion) => saveConfig(dir,{bridges:{templates}},{expectedVersion});
  const saved = await save({active:true,imports,connections},initial.version);
  const visible = publicConfig(saved).bridges.templates;
  assert(!JSON.stringify(visible).includes('synthetic-'));
  await assert.rejects(save(visible,initial.version),{code:'VERSION_CONFLICT'});
  visible.connections.reverse();
  const next = await save(visible,saved.version);
  assert.equal(next.bridges.templates.connections[0].secret,'synthetic-beta');
  await assert.rejects(saveConfig(dir,{onebot:{enabled:true}}),/停用旧/);
  await assert.rejects(save({imports:[JSON.stringify({...example,name:'changed'})]},next.version),/覆盖/);
  await assert.rejects(save({imports:[],connections:[]},next.version),/卸载/);
  visible.connections[0].settings.endpoint = 'ws://127.0.0.1:5555';
  await assert.rejects(save(visible,next.version),/FIELD_INVALID/);
  visible.connections[0].secret = 'synthetic';
  visible.connections[0].settings.endpoint = 'ws://example.invalid:5555';
  await assert.rejects(save(visible,next.version),/ENDPOINT_DENIED/);
  assert.equal((await loadConfig(dir)).version,next.version);
});
