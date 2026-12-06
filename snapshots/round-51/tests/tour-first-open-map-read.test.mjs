import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegionService } from '../src/catalog.js';
import { createWorkflowOffer, createWorkflowTourHost, WORKFLOW_TOUR_VERSION } from '../src/workflow-tour.js';
import { deferred } from './helpers/deferred.mjs';

function tourStore(seenVersion) {
  const data = { extensionUi: { theme: 'day', workflowTour: { seenVersion } } };
  return { read: () => data, update: async change => change(data) };
}

// Only the role chooser and demo frame run here. Their handlers are the production handlers.
function tourDocument() {
  class Element extends EventTarget {
    constructor(tag) {
      super();
      this.tag = tag;
      this.dataset = {};
      this.children = [];
      this.attributes = new Map();
    }
    append(...children) {
      for (const node of children) { node.parent = this; this.children.push(node); }
    }
    replaceChildren(...children) {
      this.children.forEach(node => { node.parent = null; });
      this.children = [];
      this.append(...children);
    }
    remove() {
      if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this);
      this.parent = null;
    }
    find(predicate) {
      if (predicate(this)) return this;
      for (const child of this.children) { const found = child.find(predicate); if (found) return found; }
    }
    querySelector(selector) {
      return this.find(node => selector.startsWith('.') ? node.className === selector.slice(1) : node.tag === selector);
    }
    setAttribute(key, value) { this.attributes.set(key, value); }
    removeAttribute(key) { this.attributes.delete(key); }
    getBoundingClientRect() { return { width: 400, height: 500 }; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() { doc.activeElement = this; }
  }
  const doc = {
    head: new Element('head'), body: new Element('body'),
    createElement: tag => new Element(tag),
    getElementById: id => doc.head.find(node => node.id === id) || doc.body.find(node => node.id === id),
    defaultView: { matchMedia: () => ({ matches: true }), setTimeout, clearTimeout },
  };
  return doc;
}

function tourFixture(t, seenVersion) {
  const store = tourStore(seenVersion);
  const doc = tourDocument();
  let reads = 0, returns = 0;
  const host = createWorkflowTourHost({
    store, document: doc, baseUrl: 'https://fixture.invalid/extension/', onOpen: () => { reads++; },
  });
  t.after(() => host.destroy());
  return {
    host, doc,
    version: () => store.read().extensionUi.workflowTour.seenVersion,
    counts: () => [reads, returns],
    offer: () => host.offer(() => { returns++; }),
    chooseRole() {
      doc.body.find(node => node.dataset.workflowRole === 'user').dispatchEvent(new Event('click'));
      return doc.body.querySelector('iframe');
    },
  };
}

test('the current tour does not repeat and concurrent offers for a changed tour share one launch', async () => {
  const store = tourStore(WORKFLOW_TOUR_VERSION), ready = deferred();
  let starts = 0;
  const offer = createWorkflowOffer({ store, start(scope) {
    assert.equal(scope, 'all');
    starts++;
    return ready.promise;
  } });
  assert.equal(await offer(), false);
  assert.equal(starts, 0);
  await store.update(data => { data.extensionUi.workflowTour.seenVersion = 'older-tour'; });
  const first = offer(), second = offer();
  assert.equal(starts, 1);
  assert.equal(store.read().extensionUi.workflowTour.seenVersion, 'older-tour');
  ready.resolve(true);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(await offer(), false);
  assert.equal(starts, 1);
});

test('an old tour stays silent until offered; explicitly skipping its role chooser returns once and dismisses future invitations', async t => {
  const f = tourFixture(t, 'older-tour');
  assert.equal(f.host.isOpen(), false);
  assert.deepEqual(f.counts(), [0, 0]);
  assert.equal(f.doc.body.querySelector('dialog'), undefined);
  const opening = f.offer();
  assert.equal(f.host.isOpen(), true);
  assert.equal(f.version(), 'older-tour');
  const skip = f.doc.body.find(node => Object.hasOwn(node.dataset, 'workflowRoleExit'));
  skip.dispatchEvent(new Event('click'));
  assert.equal(await opening, true);
  assert.equal(f.version(), WORKFLOW_TOUR_VERSION);
  assert.equal(f.host.isOpen(), false);
  assert.equal(await f.offer(), false);
  assert.deepEqual(f.counts(), [1, 1]);
});

test('a failed demo is eligible on the next invitation; a successful demo records its version and exits to the real map once', async t => {
  const f = tourFixture(t);
  const failed = f.offer();
  const frame = f.chooseRole();
  frame.dispatchEvent(new Event('lj-workflow-error'));
  assert.equal(await failed, false);
  frame.dispatchEvent(new Event('lj-workflow-exit'));
  assert.equal(f.version(), undefined);
  assert.deepEqual(f.counts(), [1, 1]);

  const retry = f.offer();
  const secondFrame = f.chooseRole();
  assert.notEqual(secondFrame, frame);
  secondFrame.dispatchEvent(new Event('lj-workflow-ready'));
  assert.equal(await retry, true);
  assert.equal(f.version(), WORKFLOW_TOUR_VERSION);
  assert.deepEqual(f.counts(), [2, 1]);
  secondFrame.dispatchEvent(new Event('lj-workflow-exit'));
  assert.deepEqual(f.counts(), [2, 2]);
  assert.equal(await f.offer(), false);
});

test('tearing down an in-flight demo neither records the version nor opens the old map when frame events arrive late', async t => {
  const f = tourFixture(t, 'old');
  const opening = f.offer(), frame = f.chooseRole();
  f.host.destroy();
  frame.dispatchEvent(new Event('lj-workflow-ready'));
  frame.dispatchEvent(new Event('lj-workflow-exit'));
  assert.equal(await opening, false);
  assert.equal(f.version(), 'old');
  assert.equal(f.host.isOpen(), false);
  assert.deepEqual(f.counts(), [1, 0]);
});

test('concurrent map terrain reads share the failure; the next request recovers and reuses the successful terrain', async () => {
  const land = [{ d: 'M1 1L2 2Z' }];
  let requests = 0;
  const service = createRegionService({
    baseUrl: 'https://fixture.invalid/', index: { regions: [], landOverviewPath: 'land.json' },
    fetcher: async () => ++requests === 1 ? new Response(null, { status: 503 }) : Response.json({ land }),
  });
  await Promise.all([assert.rejects(service.landOverview(), /503/), assert.rejects(service.landOverview(), /503/)]);
  assert.equal(requests, 1);
  assert.deepEqual(await service.landOverview(), land);
  assert.deepEqual(await service.landOverview(), land);
  assert.equal(requests, 2);
});
