// Tests for zip321.js — ZIP-321 specification examples + rejection cases.
// Run: node test/zip321.test.js
'use strict';
const assert = require('node:assert');
const { parsePaymentURI, buildPaymentURI, parseAmount, formatAmount, encodeMemo, decodeMemo, decodeUnifiedAddress, encodeUnifiedAddress, testVectors, blake2b } = require('../src/zip321.js');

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

// Unified Addresses built with the library encoder (ZIP-316)
const ORCHARD_BYTES = new Uint8Array(43).fill(7);
const SAPLING_BYTES = new Uint8Array(43).fill(9);
const TRANSPARENT_BYTES = new Uint8Array(20).fill(3);
const UA = encodeUnifiedAddress([
  { typecode: 0x03, bytes: ORCHARD_BYTES },
  { typecode: 0x00, bytes: TRANSPARENT_BYTES },
], 'testnet');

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

// --- ZIP-316 Unified Addresses ---
test('BLAKE2b-512 known-answer (empty input)', () => {
  const hex = [...blake2b(new Uint8Array(0), 64)].map(b => b.toString(16).padStart(2, '0')).join('');
  assert.strictEqual(hex, '786a02f742015903c6c6fd852552d272912f4740e15847618a86e217f71f5419d25e1031afee585313896444934eb04b903a685b1448b755d56f701afe9be2ce');
});

test('Unified Address encode/decode round-trip with receiver parsing', () => {
  const ua = encodeUnifiedAddress([
    { typecode: 0x03, bytes: ORCHARD_BYTES },
    { typecode: 0x02, bytes: SAPLING_BYTES },
    { typecode: 0x00, bytes: TRANSPARENT_BYTES },
  ], 'testnet');
  const decoded = decodeUnifiedAddress(ua);
  assert.strictEqual(decoded.network, 'testnet');
  assert.deepStrictEqual(decoded.receivers.map(r => r.kind), ['transparent-p2pkh', 'sapling', 'orchard']);
  assert.strictEqual(decoded.hasShieldedReceiver, true);
  assert.deepStrictEqual([...decoded.receivers[2].bytes], [...ORCHARD_BYTES]);
});

test('transparent-only Revision 0 UA rejected (shielded receiver required)', () => {
  const ua = encodeUnifiedAddress([{ typecode: 0x00, bytes: TRANSPARENT_BYTES }], 'testnet');
  assert.throws(() => decodeUnifiedAddress(ua), (e) => e.code === 'ADDRESS_INVALID');
});

test('memo permitted for UA with shielded receiver; receivers exposed in parse', () => {
  const r = parsePaymentURI(`zcash:${UA}?amount=1&memo=VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg`);
  assert.strictEqual(r.payments[0].addressKind, 'unified');
  assert.strictEqual(r.payments[0].memo, 'This is a simple memo.');
  assert.deepStrictEqual(r.payments[0].receivers.map(x => x.kind), ['transparent-p2pkh', 'orchard']);
});

test('corrupted Unified Address rejected', () => {
  const bad = UA.slice(0, -1) + (UA.endsWith('q') ? 'p' : 'q');
  assert.throws(() => decodeUnifiedAddress(bad), (e) => e.code === 'ADDRESS_INVALID');
});

// --- Typed error codes + reusable vectors ---
test('typed error codes', () => {
  const codeOf = (uri) => { try { parsePaymentURI(uri); return null; } catch (e) { return e.code; } };
  assert.strictEqual(codeOf(`zcash:${TRANSPARENT}?memo=VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg`), 'MEMO_NOT_SUPPORTED');
  assert.strictEqual(codeOf(`zcash:${SAPLING}?req-foo=1`), 'REQ_PARAM_UNKNOWN');
  assert.strictEqual(codeOf(`zcash:${SAPLING}?amount=0.123456789`), 'AMOUNT_INVALID');
  assert.strictEqual(codeOf(`zcash:${SAPLING}?memo=__8`), 'MEMO_INVALID_UTF8');
});

test('exported JSON test vectors are self-consistent', () => {
  for (const v of testVectors()) {
    if (v.valid) {
      const r = parsePaymentURI(v.uri);
      assert.strictEqual(r.totalZatoshi.toString(), v.totalZatoshi, v.name);
    } else {
      assert.throws(() => parsePaymentURI(v.uri), (e) => e.code === v.errorCode, v.name);
    }
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
