// Fastest Bulk IBAN Checksum Validator in Node
//
// Reads the single /input/<id>.in file, validates every line as an IBAN
// (strip U+0020 spaces, upper-case, 15-34 chars, /^[A-Z]{2}\d{2}[A-Z0-9]+$/,
// mod-97 of the rearranged number == 1) and writes one "CC VALID" /
// "CC INVALID" answer line per input line to /output/<id>.out.
// INPUT_DIR / OUTPUT_DIR override the directories for local testing.
//
// Speed approach: one pass over the raw input Buffer, no regex and no
// per-line strings. A 256-entry table maps each byte to its mod-97 value
// (digit -> 0-9, letter -> 10-35, anything else -> -1). The remainder is
// accumulated incrementally over the body (cleaned positions >= 4) while
// scanning; the first four cleaned values are kept aside and folded in at
// end of line, which is exactly the IBAN "move first 4 chars to the end"
// rearrangement. Answers are written byte by byte into a preallocated
// output Buffer (grown only if a pathological input ever needs more).

import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';

const inputDir = process.env.INPUT_DIR || '/input';
const outputDir = process.env.OUTPUT_DIR || '/output';

let inName = '';
for (const name of readdirSync(inputDir)) {
  if (name.endsWith('.in')) { inName = name; break; }
}
const inp = readFileSync(inputDir + '/' + inName);
const n = inp.length;

// Byte -> mod-97 value: '0'-'9' -> 0-9, 'A'-'Z'/'a'-'z' -> 10-35, else -1.
// Space (32) and LF (10) are handled before the table is consulted, and
// every byte >= 128 (UTF-8 lead/continuation of a non-ASCII letter) is -1,
// so such a letter can never be a leading letter nor match the pattern.
const VAL = new Int8Array(256).fill(-1);
for (let b = 48; b <= 57; b++) VAL[b] = b - 48;
for (let b = 65; b <= 90; b++) VAL[b] = b - 55;
for (let b = 97; b <= 122; b++) VAL[b] = b - 87;

// Output: at most 11 bytes per line ("XX INVALID\n"); start with one byte
// of capacity per input byte (plenty for real IBAN lines) and grow if an
// input of mostly empty lines ever needs more.
let out = Buffer.allocUnsafe(Math.max(65536, n));
let op = 0;

// Remainder transition table: TRANS[(rem << 8) | b] is the next mod-97
// remainder after a body byte b (digit: rem*10+v, letter: rem*100+v, both
// mod 97), or -1 for bytes that are not [A-Za-z0-9]. One table load per
// body character replaces the multiply-and-mod; measured ~11% faster than
// computing (rem * mult + v) % 97 per character on the practice input,
// and much faster than deferring the reduction (a remainder that grows
// past 2^31 leaves V8's small-integer fast path).
const TRANS = new Int16Array(97 * 256).fill(-1);
for (let r = 0; r < 97; r++) {
  for (let b = 0; b < 256; b++) {
    const v = VAL[b];
    if (v >= 0) TRANS[(r << 8) | b] = (r * (v >= 10 ? 100 : 10) + v) % 97;
  }
}

// Per-line state.
let pos = 0;        // cleaned length so far (spaces removed)
let bad = 0;        // pattern violation seen
let rem = 0;        // mod-97 remainder of the body (positions >= 4)
let c0 = 0, c1 = 0; // upper-cased first two cleaned bytes
let v0 = 0, v1 = 0, v2 = 0, v3 = 0; // values of first four cleaned chars

for (let i = 0; i < n; i++) {
  const b = inp[i];
  if (b === 10) { // LF: end of line, emit the answer
    // Fold the first four characters in at the end (the rearrangement).
    // A letter contributes two decimal digits (x100), a digit one (x10).
    let r = rem % 97;
    r = r * (v0 >= 10 ? 100 : 10) + v0;
    r = r * (v1 >= 10 ? 100 : 10) + v1;
    r = r * (v2 >= 10 ? 100 : 10) + v2;
    r = r * (v3 >= 10 ? 100 : 10) + v3;
    const valid = bad === 0 && pos >= 15 && pos <= 34 && r % 97 === 1;
    if (op + 11 > out.length) {
      const bigger = Buffer.allocUnsafe(out.length * 2);
      out.copy(bigger, 0, 0, op);
      out = bigger;
    }
    if (pos >= 2 && c0 >= 65 && c0 <= 90 && c1 >= 65 && c1 <= 90) {
      out[op++] = c0;
      out[op++] = c1;
    } else {
      out[op++] = 88; // X
      out[op++] = 88; // X
    }
    out[op++] = 32; // space
    if (valid) { // "VALID\n"
      out[op++] = 86; out[op++] = 65; out[op++] = 76;
      out[op++] = 73; out[op++] = 68; out[op++] = 10;
    } else { // "INVALID\n"
      out[op++] = 73; out[op++] = 78; out[op++] = 86; out[op++] = 65;
      out[op++] = 76; out[op++] = 73; out[op++] = 68; out[op++] = 10;
    }
    pos = 0;
    bad = 0;
    rem = 0;
  } else if (b !== 32) { // not a space: a cleaned character
    const v = VAL[b];
    if (v < 0) {
      bad = 1;
      if (pos === 0) c0 = b & 223;
      else if (pos === 1) c1 = b & 223;
    } else if (pos < 4) {
      // Head of the IBAN: remember the value, check the pattern slot
      // (positions 0-1 letters, positions 2-3 digits).
      if (pos === 0) { v0 = v; c0 = b & 223; if (v < 10) bad = 1; }
      else if (pos === 1) { v1 = v; c1 = b & 223; if (v < 10) bad = 1; }
      else if (pos === 2) { v2 = v; if (v >= 10) bad = 1; }
      else { v3 = v; if (v >= 10) bad = 1; }
    } else {
      rem = TRANS[(rem << 8) | b];
    }
    pos++;
  }
  // b === 32 (space): stripped, nothing to do.
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(outputDir + '/' + inName.slice(0, -3) + '.out', out.subarray(0, op));
