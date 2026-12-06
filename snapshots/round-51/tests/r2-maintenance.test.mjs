import test from 'node:test';
import assert from 'node:assert/strict';
import { guideStepsFor, openGuideStep } from '../ui/guide.js';
import { placeExpansionCard } from '../ui/place-expansion-settings.js';
import { placeReferenceType } from '../src/place-metadata.js';

test('the adjacent area guide opens the real settings card without toggling the preference', async () => {
  const ui = { layout: 'desktop', state: {}, bridge: {} };
  const step = guideStepsFor(ui, 'places').find(step => step.target === '[data-place-expansion="grandparentPeersEnabled"]');
  assert.equal(step.tab, 'favorites');
  const html = placeExpansionCard({ placeExpansion: {} }, (_, fields) => fields, false);
  assert.ok(html.includes(step.target.slice(1, -1)));
  const fold = { open: false };
  const summary = { closest: () => fold, click() { throw Error('Opening the guide must not toggle its input'); } };
  const doc = { querySelectorAll: () => [] };
  assert.ok(await openGuideStep(ui, step, { document: doc, find: selector => selector === step.fallbackTarget && summary }));
  assert.equal(fold.open, true);
});

test('area fallback names are everyday labels and specific place categories retain precedence', () => {
  assert.equal(placeReferenceType({ livingAreaRole: 'small' }), '周边街圈');
  assert.equal(placeReferenceType({ livingAreaRole: 'large' }), '大片区');
  assert.equal(placeReferenceType({ livingAreaRole: 'large', displayType: '车站' }), '车站');
});
