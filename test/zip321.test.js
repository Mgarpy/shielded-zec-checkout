// Tests for zip321.js — ZIP-321 specification examples + rejection cases.
// Run: node test/zip321.test.js
'use strict';
const assert = require('node:assert');
const { parsePaymentURI, buildPaymentURI, parseAmount, formatAmount, encodeMemo, decodeMemo } = require('../src/zip321.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`ok - ${name}`); }
  catch (e) { failed++; console.log(`FAIL - ${name}: ${e.message}`); }
}
function rejects(name, uri, pattern) {
  test(name, () => assert.throws(() => parsePaymentURI(uri), pattern));
}

const SAPLING = 'ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez';
const TRANSPARENT = 'tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU';

// Minimal bech32m encoder, used only to build a valid Unified Address test vector.
function makeUA() {
  const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  const polymod = (values) => {
    let chk = 1;
    for (const v of values) {
      const top = chk >> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= GEN[i];
    }
    return chk;
  };
  const hrp = 'utest';
  const expand = [...hrp].map(c => c.charCodeAt(0) >> 5).concat([0], [...hrp].map(c => c.charCodeAt(0) & 31));
  const data = Array(60).fill(0);
  const pm = polymod([...expand, ...data, 0, 0, 0, 0, 0, 0]) ^ 0x2bc830a3;
  const checksum = [0, 1, 2, 3, 4, 5].map(i => (pm >> (5 * (5 - i))) & 31);
  return hrp + '1' + [...data, ...checksum].map(v => CHARSET[v]).join('');
}
const UA = makeUA();

// --- ZIP-321 specification: valid examples ---
test('spec example 1: single shielded payment with memo + message', () => {
  const r = parsePaymentURI(`zcash:${SAPLING}?amount=1&memo=VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg&message=Thank%20you%20for%20your%20purchase`);
  assert.strictEqual(r.payments.length, 1);
  assert.strictEqual(r.payments[0].addressKind, 'sapling');
  assert.strictEqual(r.payments[0].amountZatoshi, 100000000n);
  assert.strictEqual(r.payments[0].memo, 'This is a simple memo.');
  assert.strictEqual(r.payments[0].message, 'Thank you for your purchase');
  assert.strictEqual(r.totalZatoshi, 100000000n);
});

test('spec example 2: transparent + shielded multi-payment, unicode memo', () => {
  const r = parsePaymentURI(`zcash:?address=${TRANSPARENT}&amount=123.456&address.1=${SAPLING}&amount.1=0.789&memo.1=VGhpcyBpcyBhIHVuaWNvZGUgbWVtbyDinKjwn6aE8J-PhvCfjok`);
  assert.strictEqual(r.payments.length, 2);
  assert.strictEqual(r.payments[0].addressKind, 'transparent');
  assert.strictEqual(r.payments[0].amountZatoshi, 12345600000n);
  assert.strictEqual(r.payments[1].addressKind, 'sapling');
  assert.strictEqual(r.payments[1].amountZatoshi, 78900000n);
  assert.strictEqual(r.payments[1].memo, 'This is a unicode memo ✨🦄🏆🎉');
  assert.strictEqual(r.totalZatoshi, 12424500000n);
});

test('spec memo example encoding', () => {
  assert.strictEqual(encodeMemo('This is a simple memo.'), 'VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg');
  assert.strictEqual(decodeMemo('VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg'), 'This is a simple memo.');
});

test('spec req-asset example decodes to 10055 minimal units', () => {
  const r = parsePaymentURI(`zcash:${UA}?req-asset=AEcnAAAAAAAAAADerb7v3q2-796tvu_erb7v3q2-796tvu_erb7v3q2-7xEiM0RVZneImQCqu8zd7v8AESIzRFVmd4iZqrvM3e7_`);
  assert.strictEqual(r.payments[0].addressKind, 'unified');
  assert.strictEqual(r.payments[0].asset.amount, 10055n);
});

// --- Amounts ---
test('spec amount examples', () => {
  assert.strictEqual(parseAmount('50.00'), 5000000000n);
  assert.strictEqual(parseAmount('50'), 5000000000n);
  assert.strictEqual(parseAmount('050'), 5000000000n);
  assert.strictEqual(parseAmount('0.5'), 50000000n);
  assert.strictEqual(parseAmount('00.500'), 50000000n);
  assert.strictEqual(parseAmount('0.00000001'), 1n);
  assert.strictEqual(formatAmount(12345600000n), '123.456');
  assert.strictEqual(formatAmount(100000000n), '1');
});
for (const bad of ['50,000.00', '50,00', '50.', '.5', '0.123456789', '-1', 'abc', '']) {
  test(`invalid amount rejected: "${bad}"`, () => assert.throws(() => parseAmount(bad)));
}
test('amount above 21M ZEC rejected', () => assert.throws(() => parseAmount('21000000.00000001'), /21M/));

// --- Round trips ---
test('build + parse round-trip: single shielded payment', () => {
  const uri = buildPaymentURI([{ address: SAPLING, amount: '2.5', memo: 'Invoice #42', label: 'Toko Kopi' }]);
  const r = parsePaymentURI(uri);
  assert.strictEqual(r.payments[0].amountZatoshi, 250000000n);
  assert.strictEqual(r.payments[0].memo, 'Invoice #42');
  assert.strictEqual(r.payments[0].label, 'Toko Kopi');
});

test('build + parse round-trip: multi-recipient split', () => {
  const uri = buildPaymentURI([
    { address: TRANSPARENT, amount: '1' },
    { address: SAPLING, amountZatoshi: 50000000n, memo: 'split' },
  ]);
  const r = parsePaymentURI(uri);
  assert.strictEqual(r.payments.length, 2);
  assert.strictEqual(r.totalZatoshi, 150000000n);
});

test('hier-part address equals address parameter form', () => {
  const a = parsePaymentURI(`zcash:${SAPLING}?amount=1`);
  const b = parsePaymentURI(`zcash:?address=${SAPLING}&amount=1`);
  assert.strictEqual(a.payments[0].address, b.payments[0].address);
  assert.strictEqual(a.totalZatoshi, b.totalZatoshi);
});

// --- Rejection cases (wallet-rejection behaviour) ---
rejects('memo on transparent address rejected', `zcash:${TRANSPARENT}?amount=1&memo=VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg`, /memo/);
rejects('unknown req- parameter rejected', `zcash:${SAPLING}?amount=1&req-foo=bar`, /required/);
rejects('duplicate parameter rejected', `zcash:${SAPLING}?amount=1&amount=2`, /duplicate/);
rejects('parameters without address rejected', `zcash:?amount.1=1&address=${SAPLING}`, /no address/);
rejects('amount + req-asset conflict rejected', `zcash:${UA}?amount=1&req-asset=AEcnAAAAAAAAAADerb7v3q2-796tvu_erb7v3q2-796tvu_erb7v3q2-7xEiM0RVZneImQCqu8zd7v8AESIzRFVmd4iZqrvM3e7_`, /conflict/);
rejects('req-asset on non-unified address rejected', `zcash:${SAPLING}?req-asset=AEcnAAAAAAAAAADerb7v3q2-796tvu_erb7v3q2-796tvu_erb7v3q2-7xEiM0RVZneImQCqu8zd7v8AESIzRFVmd4iZqrvM3e7_`, /Unified/);
rejects('memo with standard base64 padding rejected', `zcash:${SAPLING}?memo=VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg==`, /base64url/);
const MEMO_513 = Buffer.alloc(513, 'x').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
rejects('memo over 512 bytes rejected', `zcash:${SAPLING}?memo=${MEMO_513}`, /512/);
rejects('paramindex with leading zero rejected', `zcash:?address=${SAPLING}&amount.01=1`, /paramindex/);
rejects('sprout address rejected', 'zcash:zc1234567890abcdefghijklmnopqrstuvwxyz?amount=1', /Sprout|invalid/);
rejects('corrupted sapling checksum rejected', `zcash:${SAPLING.slice(0, -1)}q?amount=1`, /invalid/);
rejects('corrupted transparent checksum rejected', `zcash:${TRANSPARENT.slice(0, -1)}V?amount=1`, /invalid/);
rejects('non-zcash scheme rejected', `bitcoin:${SAPLING}?amount=1`, /zcash:/);
rejects('empty request rejected', 'zcash:', /empty/);
test('builder rejects memo for transparent address', () => {
  assert.throws(() => buildPaymentURI([{ address: TRANSPARENT, amount: '1', memo: 'hi' }]), /memo/);
});
test('builder rejects memo over 512 bytes', () => {
  assert.throws(() => buildPaymentURI([{ address: SAPLING, memo: 'x'.repeat(513) }]), /512/);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
