import assert from 'node:assert/strict';
import test from 'node:test';
import { buildExpressionPlan } from '../src/gateway/expression-plan.js';

const sticker = {
  resource: { id: 'st_123', kind: 'sticker', visibility: 'public' },
  dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
};
for (const explicitSticker of [true, false]) {
  test(`one-slot sticker budget: explicit=${explicitSticker}`, () => {
    const plan = buildExpressionPlan({
      text: '给你', media: [{ ...sticker, explicitSticker }], images: [sticker.dataUrl], maxUnits: 1,
    });
    assert.deepEqual(plan.units.map(u => u.kind), [explicitSticker ? 'image' : 'text']);
    assert.ok(plan.warnings.includes(explicitSticker ? 'text_omitted_for_requested_sticker' : 'optional_sticker_omitted'));
  });
}
