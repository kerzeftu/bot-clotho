import test from 'node:test';
import assert from 'node:assert/strict';
import example from '../docs/bridge-templates/example.qq-onebot11.bridge.json' with { type:'json' };
import { templateCatalog, previewTemplate } from '../src/bridges/template-catalog.js';

const json = (extra = {}) => JSON.stringify({...example,...extra});
test('template versions are immutable and import cannot shadow builtins', () => {
  const catalog = templateCatalog([json(),JSON.stringify(example,null,2),json({version:'1.0.1'})]);
  assert.equal(catalog.size,9);
  assert.equal(catalog.get('clotho.snowcat-v12@1.0.0').available,false);
  assert.equal(catalog.get('clotho.snowcat-v11@1.0.0').available,true);
  const entry = catalog.get('example.qq-onebot11@1.0.0');
  assert.throws(() => { entry.template.driver.id = 'other'; });
  assert.throws(() => templateCatalog([json(),json({name:'changed'})]),/VERSION_CONFLICT/);
  assert.throws(() => previewTemplate(json({id:'clotho.napcat'})),/RESERVED/);
});
test('reject malformed or executable imports without echoing input', () => {
  for (const [index,input] of [Buffer.of(255), ' '.repeat(131073),json().replace('{','{"\\u0069d":"private-data",'),
    json().replace('{','{"__proto__":{},'),json({name:'bad\u202E'}), json({entry:'private-data'}),
    json({fields:[...example.fields,example.fields[0]]}),json({fields:[]}),json({platform:'telegram'}),
    json({driver:{...example.driver,auth:'none'}}),json({media:null}),json({media:undefined}),
    json({extensions:{'x-example.token':'private-data'}}),json({capabilities:{'message.send':{status:'unknown',scopes:['group']}}}),
    json({capabilities:{'message.send':{status:'supported',scopes:[]}}}),json({capabilities:{'space.publish':{status:'supported',scopes:['space']}}}),
  ].entries()) assert.throws(() => previewTemplate(input), /^Error: TEMPLATE_[A-Z_]+$/, `fixture ${index}`);
});
test('missing drivers remain descriptive only', () => {
  for (const platform of ['telegram','feishu','wechat']) {
    const entry = previewTemplate(json({platform,driver:{...example.driver,id:platform}}));
    assert.equal(entry.available,false);
    assert.deepEqual(entry.template.extensions,example.extensions);
  }
});
