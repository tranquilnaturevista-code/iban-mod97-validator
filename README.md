# Fastest Bulk IBAN Checksum Validator in Node

[![Fastest Bulk IBAN Checksum Validator in Node](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![Rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/tranquilnaturevista-code/iban-mod97-validator/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![Reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/tranquilnaturevista-code/iban-mod97-validator/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Entry for the [make.fun bounty "Fastest Bulk IBAN Checksum Validator in Node"](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9) ($2, 3 paid places, free to enter).

## What it does

`main.ts` (plain JavaScript, Node.js standard library only) reads the single
`/input/<id>.in` file and writes one answer line per input line to
`/output/<id>.out`, in the same order. For each line it strips every space
(U+0020), upper-cases the rest, and answers `CC VALID` or `CC INVALID`, where
`CC` is the first two cleaned characters when both are A–Z and `XX` otherwise
(so an empty or spaces-only line answers `XX INVALID`). A line is valid when
the cleaned form is 15–34 characters, matches `/^[A-Z]{2}\d{2}[A-Z0-9]+$/`,
and the mod-97 checksum — first four characters moved to the end, letters
A–Z replaced by 10–35 — equals 1. No country list is checked. Non-ASCII
letters (accented Latin, Greek, Cyrillic) are never leading letters and never
match the pattern.

## How it is fast

One pass over the raw input `Buffer`: no regex, no per-line strings, no
`BigInt`.

- A 256-entry table maps each byte to its mod-97 value (digit → 0–9,
  letter → 10–35, anything else → −1; every UTF-8 byte ≥ 128 is −1, which is
  exactly what makes non-ASCII letters fail the pattern and the `CC` test).
- The remainder is accumulated over the body (cleaned positions ≥ 4) while
  scanning; the first four cleaned values are kept aside and folded in at end
  of line — that is the IBAN rearrangement, done without moving any data.
- Body characters update the remainder through a precomputed transition
  table `TRANS[(rem << 8) | byte]`, one load instead of a multiply-and-mod.
  (Deferring the mod-97 reduction was measured slower: a remainder that
  grows past 2^31 leaves V8's small-integer fast path.)
- Answers are written byte by byte into a preallocated output `Buffer`
  (grown only if an input of mostly empty lines ever needs more room), then
  written with a single `writeFileSync`.

## Run

```sh
node main.ts   # reads /input/<id>.in, writes /output/<id>.out
# local testing: INPUT_DIR=<dir> OUTPUT_DIR=<dir> node main.ts
```

## Local test results

All three kit examples reproduce the reference output byte for byte
(`cmp` clean): `ex1-brief` (31 bytes), `ex2-edges` (328 bytes) and
`p1-practice` (953,833 bytes; 95,189 lines from a 2.7 MB input). A synthetic
200,003-line input of mostly empty lines (exercising output-buffer growth)
also produces the expected answers.

Benchmark on the practice input, whole process including Node start-up,
21 runs each on the build machine: this entry min 325 ms / median 349 ms,
versus a naive regex + `BigInt`-per-line implementation at min 700 ms /
median 741 ms (both byte-exact). On an 8× practice input (21.6 MB) the
transition table alone improved the median from 788 ms to 701 ms against
computing `(rem * mult + v) % 97` per character.
