const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, 'seller-order-stages.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, loaded, loaded.exports);
const { sellerOrderStage, sellerOrderTabMatches, sellerOrderAction } = loaded.exports;

test('groups every current status into the requested seller stages', () => {
  const groups = {
    new: ['pending_otp', 'waiting_for_seller'],
    preparing: ['confirmed', 'processing', 'ready_for_pickup'],
    out_for_delivery: ['out_for_delivery'],
    done: ['delivered'],
  };
  for (const [stage, statuses] of Object.entries(groups)) {
    for (const status of statuses) {
      assert.equal(sellerOrderStage(status), stage);
      assert.equal(sellerOrderTabMatches(stage, status), true);
    }
  }
  for (const status of ['rejected', 'cancelled', 'return_requested', 'returned', 'unknown']) {
    assert.equal(sellerOrderStage(status), null);
    assert.equal(sellerOrderTabMatches('all', status), true);
    for (const tab of ['new', 'preparing', 'out_for_delivery', 'done']) {
      assert.equal(sellerOrderTabMatches(tab, status), false);
    }
  }
});

test('provides only the stage primary action; terminal statuses have none', () => {
  assert.equal(sellerOrderAction('waiting_for_seller'), 'accept_or_reject');
  for (const status of ['confirmed', 'processing', 'ready_for_pickup']) {
    assert.equal(sellerOrderAction(status), 'out_for_delivery');
  }
  assert.equal(sellerOrderAction('out_for_delivery'), 'mark_delivered');
  for (const status of ['delivered', 'rejected', 'cancelled', 'return_requested', 'returned']) {
    assert.equal(sellerOrderAction(status), null);
  }
});
