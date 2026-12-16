# shielded-zec-checkout

A dependency-free ZIP-321 payment-request toolkit for shielded ZEC payments,
built for Indonesian merchants and web developers.

This repository is the working prototype behind the Zcash Community Grants
application [Shielded ZEC Checkout for Indonesia](https://github.com/ZcashCommunityGrants/zcashcommunitygrants/issues/638)
(ZIP-321 JS/TS library, merchant QR point-of-sale, and Bahasa Indonesia
onboarding).

## What is here now (prototype)

`src/zip321.js` — a single-file, zero-dependency ZIP-321 builder/parser:

- Single and multi-payment URIs (multi-recipient split payments)
- Zatoshi-exact amounts via BigInt (≤8 decimals, ≤21M ZEC)
- Base64url memos (≤512 bytes), rejected for transparent addresses
- `req-` parameter rejection and `req-asset` (ZIP-227) parsing
- Address validation: transparent (Base58Check), Sapling (Bech32),
  Unified (Bech32m); Sprout rejected per ZIP-321
- Runs in Node and browsers (no npm dependencies; SHA-256 for the
  Base58Check checksum is implemented in-file)

`test/zip321.test.js` — 33 tests: the ZIP-321 specification's own valid
examples (including its memo example and the `req-asset` example decoding to
10055 minimal units), round-trips, totals, and wallet-rejection cases.

```bash
node test/zip321.test.js   # 33 passed, 0 failed
```

## Example

```js
const { buildPaymentURI, parsePaymentURI } = require('./src/zip321.js');

const uri = buildPaymentURI([
  { address: 'zs1...', amount: '0.25', memo: 'Invoice #42', label: 'Toko Kopi' },
]);
// zcash:zs1...?amount=0.25&memo=SW52b2ljZSAjNDI&label=Toko%20Kopi

const parsed = parsePaymentURI(uri);
parsed.totalZatoshi; // 25000000n
```

## Roadmap (grant milestones)

- **M1 — Library hardening:** TypeScript types, conformance test vectors
  cross-checked against the ZIP-321 text and the Swift/Kotlin
  implementations, npm package, CI, docs with live examples.
- **M2 — Merchant POS:** static, no-backend, no-custody web point-of-sale —
  amount + invoice memo → ZIP-321 QR for shielded payment, multi-recipient
  splits, printable QR, offline after first load.
- **M3 — Bahasa Indonesia onboarding:** illustrated guides and short videos,
  plus at least 10 Indonesian micro-merchants onboarded to accept shielded
  ZEC, reported publicly with their consent.

## Known prototype limitations (addressed in M1 hardening)

- Unified Address receivers are not yet decoded: a memo is accepted for any
  Unified Address, although a UA encoding only a transparent receiver cannot
  carry a memo. M1 adds receiver parsing per ZIP-316.
- Network (mainnet/testnet) matching is not enforced yet.
- `req-asset` is parsed (version byte, amount, asset id bytes) but asset-id
  decoding per ZIP-227 lands in M1.

## License

MIT. All work developed in public.
