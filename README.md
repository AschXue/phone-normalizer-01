[![make.fun · u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/AschXue/phone-normalizer-01/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/AschXue/phone-normalizer-01/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)

# Fastest Phone Normalizer

[![Repo size](https://img.shields.io/github/repo-size/AschXue/phone-normalizer-01)](https://github.com/AschXue/phone-normalizer-01)
[![Top language](https://img.shields.io/github/languages/top/AschXue/phone-normalizer-01)](https://github.com/AschXue/phone-normalizer-01)
[![License](https://img.shields.io/github/license/AschXue/phone-normalizer-01)](https://github.com/AschXue/phone-normalizer-01/blob/main/LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/AschXue/phone-normalizer-01)](https://github.com/AschXue/phone-normalizer-01/commits/main)

Reads messy international phone numbers on stdin, one per line, and writes
E.164 numbers on stdout, one per line. Node.js, no dependencies, fully
offline.

```sh
$ printf '+44 (0)20 7946 0958\n011 81 90-1234-5678\n62 0812-3456-7890\n' | node main.js
+442079460958
+819012345678
+6281234567890
```

## What it handles

- Mixed spacing, dashes, dots, slashes and parentheses: `+1 (415) 555-0132`,
  `44/20/7946/0958`, `415.555.0132`
- A leading `+`, or none at all — the country is detected from the calling
  code (`62 812 ...` → Indonesia, `81 90 ...` → Japan)
- IDD / exit prefixes `00` and `011`, and — when the primary parse is not a
  valid number — `0011`, `810`, `010`, `001` and friends
- Leading zeros and national trunk prefixes written after the calling code:
  `+44 020 ...`, `+33 (0)1 ...`, `+36 (06) 30 ...` (Hungary),
  `+7 8 916 ...` (Russia), `+375 8 029 ...` (Belarus)
- Countries whose NSN legitimately starts with `0`, where the zero is kept:
  Italy `+39 06 ...`, Côte d'Ivoire `+225 07 ...`, Benin, Gabon, Congo,
  San Marino
- Special national forms: Argentina `<area>15...` → `9<area>...`,
  Mexico `044`/`045`/`01`/old mobile `1`, Brazil `0<carrier>...`,
  Colombia `03...`
- Extensions (`ext. 89`, `x123`, `;ext=`, `#`), vanity numbers
  (`1-800-FLOWERS`), `tel:` URIs and common non-ASCII digits
- A calling-code table covering essentially every ITU country code, with
  per-country NSN length ranges and trunk rules, used both for the fast
  path and to disambiguate unusual forms

Empty lines are skipped. A line that matches no calling code is still
emitted as `+` followed by its digits (best effort) rather than dropped.

## How it is fast

One manual scan over the whole stdin buffer (no regex, no line splitting),
longest-prefix calling-code lookup in flat arrays, and a deterministic
fast path for the primary interpretation. A scored candidate search runs
only for ambiguous or unusual forms, resolving them by calling-code and
NSN-length validity. Output is written in a single buffered write.

## Tests

```sh
node test.js
```

Feeds 100+ messy numbers from every region through `main.js` and checks the
E.164 output line by line.

## License

MIT — see [LICENSE](LICENSE).
