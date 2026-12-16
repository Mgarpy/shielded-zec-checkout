// zip321.js — dependency-free ZIP-321 payment request URI builder/parser.
//
// Implements the ZIP-321 grammar and semantics (https://zips.z.cash/zip-0321):
// single + multi-payment URIs, zatoshi-exact BigInt amounts, base64url memos
// (<=512 bytes, shielded only), req- parameter rejection, paramindex rules,
// and address validation for transparent (Base58Check), Sapling (Bech32) and
// Unified (Bech32m) addresses. Sprout addresses are rejected per ZIP-321.
//
// No npm dependencies. SHA-256 (needed only for the Base58Check checksum) is
// implemented below so the file also runs unchanged in browsers.

'use strict';

// ---------------------------------------------------------------------------
// SHA-256 (compact, public-domain style implementation for Base58Check)
// ---------------------------------------------------------------------------
const SHA256_K = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
];
function sha256(bytes) {
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19;
  const bitLen = bytes.length * 8;
  const withOne = bytes.length + 1;
  const paddedLen = withOne + ((64 - (withOne % 64) + 56) % 64) + 8;
  const msg = new Uint8Array(paddedLen);
  msg.set(bytes); msg[bytes.length] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(paddedLen - 4, bitLen >>> 0);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000));
  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i-15],7) ^ rotr(w[i-15],18) ^ (w[i-15] >>> 3);
      const s1 = rotr(w[i-2],17) ^ rotr(w[i-2],19) ^ (w[i-2] >>> 10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
    }
    h0=(h0+a)>>>0; h1=(h1+b)>>>0; h2=(h2+c)>>>0; h3=(h3+d)>>>0;
    h4=(h4+e)>>>0; h5=(h5+f)>>>0; h6=(h6+g)>>>0; h7=(h7+h)>>>0;
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  [h0,h1,h2,h3,h4,h5,h6,h7].forEach((v, i) => odv.setUint32(i * 4, v));
  return out;
}

// ---------------------------------------------------------------------------
// Base58Check (transparent addresses)
// ---------------------------------------------------------------------------
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Decode(str) {
  if (!str || /[^1-9A-HJ-NP-Za-km-z]/.test(str)) return null;
  let n = 0n;
  for (const ch of str) n = n * 58n + BigInt(B58.indexOf(ch));
  let hex = n.toString(16); if (hex.length % 2) hex = '0' + hex;
  const body = n === 0n ? [] : [...Buffer.from(hex, 'hex')];
  let zeros = 0; while (zeros < str.length && str[zeros] === '1') zeros++;
  return new Uint8Array([...Array(zeros).fill(0), ...body]);
}
function isValidTransparentAddress(addr) {
  const raw = base58Decode(addr);
  if (!raw || raw.length !== 26) return false; // 2 prefix + 20 hash + 4 checksum
  const payload = raw.slice(0, 22), check = raw.slice(22);
  const expect = sha256(sha256(payload)).slice(0, 4);
  if (!check.every((b, i) => b === expect[i])) return false;
  const p0 = payload[0], p1 = payload[1];
  // mainnet P2PKH 0x1CB8, P2SH 0x1CBD; testnet P2PKH 0x1D25, P2SH 0x1CBA
  return (p0 === 0x1c && (p1 === 0xb8 || p1 === 0xbd)) || (p0 === 0x1d && p1 === 0x25) || (p0 === 0x1c && p1 === 0xba);
}

// ---------------------------------------------------------------------------
// Bech32 / Bech32m (Sapling + Unified addresses)
// ---------------------------------------------------------------------------
const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Polymod(values) {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= GEN[i];
  }
  return chk;
}
function bech32HrpExpand(hrp) {
  const out = [];
  for (const c of hrp) out.push(c.charCodeAt(0) >> 5);
  out.push(0);
  for (const c of hrp) out.push(c.charCodeAt(0) & 31);
  return out;
}
function bech32Verify(addr, encoding) {
  // encoding: 'bech32' (const 1) or 'bech32m' (const 0x2bc830a3)
  if (addr.length < 8 || addr.length > 512) return false;
  if (addr.toLowerCase() !== addr && addr.toUpperCase() !== addr) return false;
  const s = addr.toLowerCase();
  const pos = s.lastIndexOf('1');
  if (pos < 1 || pos + 7 > s.length) return false;
  const hrp = s.slice(0, pos);
  const data = [];
  for (const c of s.slice(pos + 1)) {
    const v = BECH32_CHARSET.indexOf(c);
    if (v === -1) return false;
    data.push(v);
  }
  const expect = encoding === 'bech32m' ? 0x2bc830a3 : 1;
  return bech32Polymod([...bech32HrpExpand(hrp), ...data]) === expect;
}
function classifyAddress(addr) {
  if (typeof addr !== 'string' || !/^[A-Za-z0-9]+$/.test(addr)) return null;
  const lower = addr.toLowerCase();
  if (lower.startsWith('zc')) return 'sprout'; // must be rejected by caller
  if (lower.startsWith('zs1') || lower.startsWith('ztestsapling1')) {
    return bech32Verify(addr, 'bech32') ? 'sapling' : null;
  }
  if (lower.startsWith('u1') || lower.startsWith('utest1')) {
    return bech32Verify(addr, 'bech32m') ? 'unified' : null;
  }
  if (isValidTransparentAddress(addr)) return 'transparent';
  return null;
}

// ---------------------------------------------------------------------------
// Amounts (zatoshi-exact, BigInt)
// ---------------------------------------------------------------------------
const ZATOSHI_PER_ZEC = 100000000n;
const MAX_ZEC = 21000000n;
function parseAmount(str) {
  // Grammar: 1*DIGIT [ "." 1*8DIGIT ]; leading/trailing zeros ignored.
  if (!/^\d+(\.\d{1,8})?$/.test(str)) throw new Error(`invalid amount: ${str}`);
  const [whole, frac = ''] = str.split('.');
  const zatoshi = BigInt(whole) * ZATOSHI_PER_ZEC + BigInt((frac + '00000000').slice(0, 8) || '0');
  if (zatoshi > MAX_ZEC * ZATOSHI_PER_ZEC) throw new Error(`amount exceeds 21M ZEC: ${str}`);
  return zatoshi;
}
function formatAmount(zatoshi) {
  const whole = zatoshi / ZATOSHI_PER_ZEC;
  const frac = (zatoshi % ZATOSHI_PER_ZEC).toString().padStart(8, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

// ---------------------------------------------------------------------------
// Memo (base64url, unpadded, <=512 bytes decoded)
// ---------------------------------------------------------------------------
function encodeMemo(text) {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 512) throw new Error('memo exceeds 512 bytes');
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeMemo(b64url) {
  if (/[+/=]/.test(b64url)) throw new Error('memo must be base64url without padding');
  if (!/^[A-Za-z0-9_-]*$/.test(b64url)) throw new Error('memo is not valid base64url');
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  let bin;
  try { bin = atob(b64); } catch { throw new Error('memo is not valid base64url'); }
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  if (bytes.length > 512) throw new Error('memo exceeds 512 bytes');
  return new TextDecoder().decode(bytes);
}

// ---------------------------------------------------------------------------
// req-asset (ZIP-227 custom assets, version 0x00)
// ---------------------------------------------------------------------------
function parseReqAsset(b64url) {
  if (/[+/=]/.test(b64url) || !/^[A-Za-z0-9_-]*$/.test(b64url)) throw new Error('req-asset is not valid base64url');
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  let bin;
  try { bin = atob(b64); } catch { throw new Error('req-asset is not valid base64url'); }
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  if (bytes.length < 9 || bytes[0] !== 0x00) throw new Error('unsupported req-asset version');
  let amount = 0n;
  for (let i = 8; i >= 1; i--) amount = (amount << 8n) | BigInt(bytes[i]);
  return { amount, assetIdBytes: bytes.slice(9) };
}

// ---------------------------------------------------------------------------
// URI parsing
// ---------------------------------------------------------------------------
const KNOWN_PARAMS = new Set(['address', 'amount', 'memo', 'label', 'message', 'req-asset']);
function parsePaymentURI(uri) {
  if (typeof uri !== 'string' || !uri.startsWith('zcash:')) throw new Error('URI must start with zcash:');
  const rest = uri.slice('zcash:'.length);
  const qPos = rest.indexOf('?');
  const hierAddr = qPos === -1 ? rest : rest.slice(0, qPos);
  const query = qPos === -1 ? '' : rest.slice(qPos + 1);
  if (hierAddr && !/^[A-Za-z0-9]+$/.test(hierAddr)) throw new Error('invalid address in URI path');
  if (!hierAddr && !query) throw new Error('empty payment request');

  const payments = new Map(); // index ('' or number string) -> payment object
  const seen = new Set();
  const getPayment = (idx) => {
    if (!payments.has(idx)) payments.set(idx, { index: idx });
    return payments.get(idx);
  };
  if (hierAddr) getPayment('').address = hierAddr;

  if (query) {
    for (const pair of query.split('&')) {
      if (!pair) throw new Error('empty parameter');
      const eq = pair.indexOf('=');
      const rawName = eq === -1 ? pair : pair.slice(0, eq);
      const value = eq === -1 ? '' : pair.slice(eq + 1);
      const m = rawName.match(/^([A-Za-z][A-Za-z0-9+-]*?)(\.\d+)?$/);
      if (!m) throw new Error(`invalid parameter name: ${rawName}`);
      const name = m[1];
      let idx = '';
      if (m[2]) {
        const digits = m[2].slice(1);
        if (!/^[1-9]\d{0,3}$/.test(digits)) throw new Error(`invalid paramindex: ${rawName}`);
        idx = digits;
      }
      const key = `${name}.${idx}`;
      if (seen.has(key)) throw new Error(`duplicate parameter: ${rawName}`);
      seen.add(key);
      if (name.startsWith('req-') && name !== 'req-asset') throw new Error(`unknown required parameter: ${name}`);
      const p = getPayment(idx);
      switch (name) {
        case 'address':
          if (!/^[A-Za-z0-9]+$/.test(value)) throw new Error('invalid address parameter');
          if (p.address) throw new Error('duplicate address for payment');
          p.address = value;
          break;
        case 'amount': p.amountZatoshi = parseAmount(value); break;
        case 'memo': p.memo = decodeMemo(value); p.memoEncoded = value; break;
        case 'label': p.label = decodeQchar(value); break;
        case 'message': p.message = decodeQchar(value); break;
        case 'req-asset': p.asset = parseReqAsset(value); break;
        default: (p.otherParams ??= {})[name] = decodeQchar(value); break;
      }
    }
  }

  const list = [...payments.values()].sort((a, b) => (a.index === '' ? -1 : b.index === '' ? 1 : Number(a.index) - Number(b.index)));
  for (const p of list) {
    if (!p.address) throw new Error(`payment ${p.index || '(first)'} has parameters but no address`);
    const kind = classifyAddress(p.address);
    if (!kind) throw new Error(`invalid Zcash address: ${p.address}`);
    if (kind === 'sprout') throw new Error('Sprout addresses must not be used in payment requests');
    p.addressKind = kind;
    if (p.amountZatoshi !== undefined && p.asset) throw new Error('amount and req-asset conflict at same payment');
    if (p.memo !== undefined && kind === 'transparent') throw new Error('memo is not permitted for a transparent address');
    if (p.asset && kind !== 'unified') throw new Error('custom asset payments require a Unified Address');
  }
  const totalZatoshi = list.reduce((sum, p) => sum + (p.amountZatoshi ?? 0n), 0n);
  return { payments: list, totalZatoshi };
}
function decodeQchar(value) {
  try { return decodeURIComponent(value); } catch { throw new Error('invalid percent-encoding'); }
}
function encodeQchar(text) {
  return encodeURIComponent(text).replace(/%20/g, '%20');
}

// ---------------------------------------------------------------------------
// URI building
// ---------------------------------------------------------------------------
function buildPaymentURI(payments) {
  if (!Array.isArray(payments) || payments.length === 0) throw new Error('at least one payment is required');
  const parts = [];
  payments.forEach((p, i) => {
    const kind = classifyAddress(p.address);
    if (!kind) throw new Error(`invalid Zcash address: ${p.address}`);
    if (kind === 'sprout') throw new Error('Sprout addresses must not be used in payment requests');
    const idx = i === 0 ? '' : `.${i}`;
    const amountZatoshi = p.amountZatoshi !== undefined ? BigInt(p.amountZatoshi)
      : p.amount !== undefined ? parseAmount(String(p.amount)) : undefined;
    if (amountZatoshi !== undefined && p.asset) throw new Error('amount and req-asset conflict at same payment');
    if (p.memo !== undefined && kind === 'transparent') throw new Error('memo is not permitted for a transparent address');
    if (payments.length > 1 || i > 0) parts.push(`address${idx}=${p.address}`);
    if (amountZatoshi !== undefined) parts.push(`amount${idx}=${formatAmount(amountZatoshi)}`);
    if (p.memo !== undefined) parts.push(`memo${idx}=${encodeMemo(p.memo)}`);
    if (p.label !== undefined) parts.push(`label${idx}=${encodeQchar(p.label)}`);
    if (p.message !== undefined) parts.push(`message${idx}=${encodeQchar(p.message)}`);
  });
  const base = payments.length === 1 ? `zcash:${payments[0].address}` : 'zcash:';
  return parts.length ? `${base}?${parts.join('&')}` : base;
}

module.exports = { parsePaymentURI, buildPaymentURI, parseAmount, formatAmount, encodeMemo, decodeMemo, classifyAddress };
