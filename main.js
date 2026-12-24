'use strict';
/*
 * Fastest Phone Normalizer
 * stdin:  one messy international phone number per line
 * stdout: one E.164 number per line  (+<country calling code><NSN>)
 *
 * Handles mixed spacing / dashes / dots / slashes / parentheses,
 * a leading '+' or none, IDD prefixes 00 and 011 (plus 0011/810/010/001
 * and other exit codes when the primary parse is not a valid number),
 * leading zeros, national trunk prefixes written after the calling code
 * (0, (0), 06, 8, 80, ...), extensions (ext / x / ; / #), vanity letters,
 * tel: URIs and common non-ASCII digits. Fully offline, no dependencies.
 *
 * Strategy for speed + correctness:
 *  - one manual scan over the whole stdin buffer (no regex, no split),
 *  - a fast path for the primary interpretation (plus / bare calling
 *    code / 00 / 011) using longest-prefix calling-code lookup and
 *    deterministic trunk rules,
 *  - a scored candidate search only when the primary parse is not a
 *    plausible number, which resolves ambiguous exit codes and trunk
 *    forms by calling-code + NSN-length validity.
 */

// Calling-code table: "cc:minNSN-maxNSN:trunk"
// trunk: 0 = strip leading 0(s)   6 = strip 06 (Hungary)
//        8 = strip trunk 8 / 80    K = leading 0 is part of the NSN, keep it
//        S = special (AR/MX/BR/CO rules below, otherwise strip 0)
//        . = no trunk; a leading 0 is only dropped if it makes the
//            length impossible (e.g. +34 0612... or +47 0412...)
const TABLE =
  '1:10-10:. 7:10-10:8 ' +
  '20:8-10:0 27:9-9:0 30:10-10:. 31:9-9:0 32:8-9:0 33:9-9:0 34:9-9:. ' +
  '36:8-9:6 39:7-11:K 40:9-9:0 41:9-9:0 43:6-13:0 44:9-10:0 45:8-8:. ' +
  '46:7-10:0 47:8-8:. 48:9-9:0 49:5-11:0 51:8-9:0 52:10-10:S 53:8-8:0 ' +
  '54:10-11:S 55:10-11:S 56:9-9:0 57:10-10:S 58:10-10:0 60:8-10:0 ' +
  '61:9-9:0 62:8-12:0 63:9-10:0 64:8-10:0 65:8-8:. 66:8-9:0 81:9-10:0 ' +
  '82:8-10:0 84:9-10:0 86:10-11:0 90:10-10:0 91:10-11:0 92:9-10:0 ' +
  '93:9-9:0 94:9-9:0 95:7-10:0 98:10-10:0 ' +
  '211:9-9:0 212:9-9:0 213:8-9:0 216:8-8:. 218:9-10:0 220:7-7:. ' +
  '221:9-9:. 222:8-8:. 223:8-8:. 224:9-9:. 225:10-10:K 226:8-8:. ' +
  '227:8-8:. 228:8-8:. 229:8-10:K 230:7-8:. 231:7-9:0 232:8-8:0 ' +
  '233:9-9:0 234:8-10:0 235:8-8:. 236:8-8:. 237:9-9:. 238:7-7:. ' +
  '239:7-7:. 240:9-9:. 241:7-9:K 242:9-9:K 243:9-9:0 244:9-9:. ' +
  '245:7-9:. 246:7-7:. 248:7-7:. 249:9-9:0 250:9-9:0 251:9-9:0 ' +
  '252:8-9:0 253:8-8:. 254:9-9:0 255:9-9:0 256:9-9:0 257:8-8:. ' +
  '258:8-9:0 260:9-9:0 261:9-9:0 262:9-9:0 263:9-10:0 264:8-10:0 ' +
  '265:7-9:0 266:8-8:. 267:7-8:. 268:8-8:. 269:7-7:. 290:5-5:. ' +
  '291:7-7:0 297:7-7:. 298:6-6:. 299:6-6:. ' +
  '350:8-8:. 351:9-9:. 352:6-11:. 353:7-10:0 354:7-9:. 355:8-9:0 ' +
  '356:8-8:. 357:8-11:. 358:6-12:0 359:8-9:0 370:8-8:8 371:8-8:. ' +
  '372:7-8:. 373:8-8:0 374:8-8:0 375:9-9:8 376:6-9:. 377:8-9:0 ' +
  '378:6-10:K 379:10-10:K 380:9-9:0 381:8-10:0 382:8-9:0 383:8-9:0 ' +
  '385:8-9:0 386:8-8:0 387:8-9:0 388:9-12:. 389:8-8:0 420:9-9:0 ' +
  '421:9-9:0 423:7-9:. ' +
  '500:5-5:. 501:7-7:. 502:8-8:. 503:8-8:. 504:8-8:. 505:8-8:. ' +
  '506:8-8:. 507:7-8:. 508:6-6:. 509:8-8:. 590:9-9:0 591:8-8:0 ' +
  '592:7-7:. 593:8-9:0 594:9-9:0 595:8-10:0 596:9-9:0 597:6-7:. ' +
  '598:8-8:0 599:7-9:0 ' +
  '670:7-8:. 672:6-9:. 673:7-7:. 674:7-7:. 675:7-10:. 676:5-7:. ' +
  '677:5-7:. 678:5-7:. 679:7-7:. 680:7-7:. 681:6-6:. 682:5-5:. ' +
  '683:4-4:. 685:5-7:. 686:5-8:. 687:6-6:. 688:5-6:. 689:6-8:0 ' +
  '690:4-4:. 691:7-7:. 692:7-7:. ' +
  '800:8-8:. 808:8-8:. 850:7-10:0 852:8-9:. 853:8-8:. 855:8-9:0 ' +
  '856:8-10:0 870:9-9:. 878:10-10:. 880:9-10:0 881:8-9:. 882:8-10:. ' +
  '883:8-10:. 886:8-10:0 888:8-8:. ' +
  '960:7-7:. 961:7-8:0 962:8-9:0 963:9-10:0 964:9-10:0 965:8-8:. ' +
  '966:9-9:0 967:7-9:0 968:8-8:. 970:8-9:0 971:8-9:0 972:8-9:0 ' +
  '973:8-8:. 974:8-8:. 975:7-8:0 976:8-8:0 977:8-10:0 979:9-9:. ' +
  '991:9-9:. 992:9-9:0 993:8-8:0 994:9-9:0 995:9-9:0 996:9-9:0 998:9-9:0';

// info[ccLen][ccNumber] = packed int:
//   ccLen | minNSN<<2 | maxNSN<<6 | trunkCharCode<<10 | ccNumber<<17
const info = [null, new Array(10), new Array(100), new Array(1000)];
for (const entry of TABLE.split(' ')) {
  const a = entry.indexOf(':');
  const b = entry.indexOf('-', a);
  const c = entry.indexOf(':', b);
  const cc = entry.slice(0, a);
  info[cc.length][+cc] = cc.length |
    (+entry.slice(a + 1, b) << 2) |
    (+entry.slice(b + 1, c) << 6) |
    (entry.charCodeAt(c + 1) << 10) |
    (+cc << 17);
}
const TRUNK0 = 48; // '0'
const TRUNK06 = 54; // '6'
const TRUNK8 = 56; // '8'
const KEEP = 75; // 'K'
const SPECIAL = 83; // 'S'

// Longest-prefix calling-code lookup. Calling codes are prefix-free
// apart from the 1 / 7 zones, so the longest match is the country.
// Returns the packed table entry, or 0 for no match.
function lookup(s) {
  if (s.length >= 3) {
    const v = info[3][(s.charCodeAt(0) - 48) * 100 + (s.charCodeAt(1) - 48) * 10 + (s.charCodeAt(2) - 48)];
    if (v) return v;
  }
  if (s.length >= 2) {
    const v = info[2][(s.charCodeAt(0) - 48) * 10 + (s.charCodeAt(1) - 48)];
    if (v) return v;
  }
  if (s.length >= 1) {
    const v = info[1][s.charCodeAt(0) - 48];
    if (v) return v;
  }
  return 0;
}

function nanpOk(nsn) {
  // Area code and exchange may not start with 0 or 1.
  return nsn.length === 10 &&
    nsn.charCodeAt(0) >= 50 && nsn.charCodeAt(3) >= 50;
}

// Argentina: national mobile form <area>15<subscriber> (optionally with
// trunk 0) is E.164 9<area><subscriber>. Returns the NSN or null.
function argentinaMobile(r) {
  const off = r.charCodeAt(0) === 48 ? 1 : 0;
  if (r.length - off !== 12) return null;
  for (let area = 2; area <= 4; area++) {
    if (r.charCodeAt(off + area) === 49 && r.charCodeAt(off + area + 1) === 53) {
      return '9' + r.slice(off, off + area) + r.slice(off + area + 2);
    }
  }
  return null;
}

// Deterministic special-country rewrites. Returns NSN or null.
function special(cc, r) {
  if (cc === '54') return argentinaMobile(r);
  if (cc === '52') { // Mexico: 044/045 + NSN, 01 + NSN, old mobile 1 + NSN
    if (r.length === 13 && r.startsWith('04') && (r[2] === '4' || r[2] === '5')) return r.slice(3);
    if (r.length === 12 && r.startsWith('01')) return r.slice(2);
    if (r.length === 11 && r[0] === '1') return r.slice(1);
    return null;
  }
  if (cc === '55') { // Brazil: 0 + carrier(2) + area + subscriber
    if (r[0] === '0' && (r.length === 13 || r.length === 14)) return r.slice(3);
    return null;
  }
  if (cc === '57') { // Colombia: 03 + mobile
    if (r.length === 12 && r.startsWith('03')) return r.slice(2);
    return null;
  }
  if (cc === '1') { // doubled NANP country code: +1 1 415 ...
    if (r.length === 11 && r[0] === '1') return r.slice(1);
    return null;
  }
  return null;
}

// Fast path: primary interpretation only. Returns E.164 or null when the
// number needs the scored candidate search (ambiguous / unusual form).
function fastPath(s) {
  const hit = lookup(s);
  if (!hit) return null;
  const ccLen = hit & 3, min = (hit >> 2) & 15, max = (hit >> 6) & 15;
  const trunk = (hit >> 10) & 127, ccNum = hit >> 17;
  const rLen = s.length - ccLen;
  const r0 = s.charCodeAt(ccLen);

  if (trunk === SPECIAL || ccNum === 1) {
    const sp = special(s.slice(0, ccLen), s.slice(ccLen));
    if (sp !== null && sp.length >= min && sp.length <= max) {
      return '+' + s.slice(0, ccLen) + sp;
    }
  }

  if (r0 === 48) { // NSN starts with 0: trunk or kept zero
    if (trunk === KEEP) {
      if (rLen >= min && rLen <= max) return '+' + s;
      if (s.charCodeAt(ccLen + 1) === 48 && rLen - 1 >= min && rLen - 1 <= max) {
        return '+' + s.slice(0, ccLen) + s.slice(ccLen + 1); // doubled kept zero
      }
      return null;
    }
    if (trunk === TRUNK06 && s.charCodeAt(ccLen + 1) === 54 &&
        rLen - 2 >= min && rLen - 2 <= max) {
      return '+' + s.slice(0, ccLen) + s.slice(ccLen + 2);
    }
    let z = 1;
    while (s.charCodeAt(ccLen + z) === 48) z++;
    const strippedLen = rLen - z;
    if (trunk === TRUNK0 || trunk === SPECIAL || trunk === TRUNK06 || trunk === TRUNK8) {
      if (strippedLen >= min && strippedLen <= max) {
        return '+' + s.slice(0, ccLen) + s.slice(ccLen + z);
      }
      return null;
    }
    // No-trunk country: drop the zero(s) only if the length demands it.
    if ((rLen < min || rLen > max) && strippedLen >= min && strippedLen <= max) {
      return '+' + s.slice(0, ccLen) + s.slice(ccLen + z);
    }
    return null;
  }

  if (r0 === 56 && (trunk === TRUNK8 || ccNum === 380)) {
    if (rLen === max + 1) return '+' + s.slice(0, ccLen) + s.slice(ccLen + 1);
    if (s.charCodeAt(ccLen + 1) === 48 && rLen === max + 2) {
      return '+' + s.slice(0, ccLen) + s.slice(ccLen + 2);
    }
  }

  if (rLen >= min && rLen <= max) {
    // NANP area/exchange may not start with 0/1; another parse may fit.
    if (ccNum === 1 && (r0 < 50 || s.charCodeAt(ccLen + 3) < 50)) return null;
    return '+' + s;
  }
  return null;
}

// ---- scored candidate search (unusual forms only) ----

function scoreVariant(cc, min, max, trunk, nsn, bonus) {
  let score = bonus;
  const len = nsn.length;
  if (len >= min && len <= max) score += 100;
  else score -= 35 * (len < min ? min - len : len - max);
  if (nsn.charCodeAt(0) === 48) score += trunk === KEEP ? 12 : -38;
  if (cc === '1' && len === 10) {
    score += nsn.charCodeAt(0) >= 50 ? 10 : -40;
    score += nsn.charCodeAt(3) >= 50 ? 10 : -40;
  }
  return score;
}

function evaluate(s, prior, offset, hint, best) {
  const hit = lookup(s);
  if (!hit) return best;
  const ccLen = hit & 3, min = (hit >> 2) & 15, max = (hit >> 6) & 15;
  const trunk = (hit >> 10) & 127;
  const cc = s.slice(0, ccLen);
  const r = s.slice(ccLen);
  const variants = [[r, 3]]; // as-is, small preservation bonus

  const sp = special(cc, r);
  if (sp !== null) variants.push([sp, 42]);
  if (r.charCodeAt(0) === 48) {
    let b;
    if (trunk === TRUNK0 || trunk === SPECIAL) b = 30;
    else if (trunk === TRUNK06) b = r.charCodeAt(1) === 54 ? 5 : 30;
    else if (trunk === TRUNK8) b = 20;
    else if (trunk === KEEP) b = -45;
    else b = -5;
    variants.push([r.slice(1), b]);
    let z = 1;
    while (r.charCodeAt(z) === 48) z++;
    if (z > 1) variants.push([r.slice(z), trunk === KEEP ? -45 : 28]);
    if (trunk === TRUNK06 && r.charCodeAt(1) === 54) variants.push([r.slice(2), 38]);
  }
  if (r.charCodeAt(0) === 56 && (trunk === TRUNK8 || cc === '380' || cc === '375')) {
    variants.push([r.slice(1), 32]);
    if (r.charCodeAt(1) === 48) variants.push([r.slice(2), 38]);
  }
  if (r.length > ccLen && r.startsWith(cc)) variants.push([r.slice(ccLen), 0]);

  const hintHere = hint === offset + ccLen && r.charCodeAt(0) === 48;
  for (let i = 0; i < variants.length; i++) {
    let nsn = variants[i][0];
    let bonus = variants[i][1];
    if (hintHere && nsn.length < r.length) bonus += 12; // "(0)" notation
    let score = prior + scoreVariant(cc, min, max, trunk, nsn, bonus);
    if (score > best.score) best = { score, out: '+' + cc + nsn };
    if (nsn.length > max && nsn.length - max <= 6) {
      // Trailing extension digits with no marker. Heavily penalised so
      // any genuinely valid alternative parse (e.g. an exit-code form)
      // always beats guessing that digits were an extension.
      const cut = nsn.slice(0, max);
      score = prior + scoreVariant(cc, min, max, trunk, cut, bonus - 90);
      if (score > best.score) best = { score, out: '+' + cc + cut };
    }
  }
  return best;
}

function candidatePath(d, plus, hint) {
  let best = { score: -Infinity, out: null };
  const seen = new Set();
  const tryParse = (s, prior, offset) => {
    if (!s || seen.has(s)) return;
    seen.add(s);
    best = evaluate(s, prior, offset, hint, best);
  };

  tryParse(d, plus ? 50 : (d[0] === '0' ? -30 : 50), 0);
  if (d.startsWith('00')) {
    tryParse(d.slice(2), plus ? 20 : 55, 2);
    let z = 2;
    while (d.charCodeAt(z) === 48) z++;
    if (z > 2) tryParse(d.slice(z), 40, z); // 00044... leading zeros
  }
  if (d.startsWith('011')) tryParse(d.slice(3), plus ? 20 : 55, 3);
  if (d.startsWith('0011')) tryParse(d.slice(4), 45, 4); // AU exit
  if (d.startsWith('001') || d.startsWith('002') ||
      d.startsWith('008') || d.startsWith('009')) {
    tryParse(d.slice(3), 30, 3); // KR/SG/... exit
  }
  if (d.startsWith('010')) tryParse(d.slice(3), 35, 3); // JP exit
  if (d.startsWith('810')) tryParse(d.slice(3), 25, 3); // RU/KZ exit
  if (d[0] === '0') {
    tryParse(d.slice(1), 15, 1); // single leading zero before the code
    let z = 1;
    while (d.charCodeAt(z) === 48) z++;
    if (z > 1) tryParse(d.slice(z), 20, z);
  }
  // Distinctive national forms, only if no international parse is valid:
  if (d.length === 11 && d[0] === '8') tryParse('7' + d.slice(1), 10, 0); // RU/KZ 8...
  if (d.length === 10 && nanpOk(d)) tryParse('1' + d, 5, 0); // NANP national

  if (best.out) return best.out;
  // Nothing matched a calling code: best effort, still emit +digits.
  let s = d;
  if (s.startsWith('00')) s = s.slice(2);
  else if (s.startsWith('011')) s = s.slice(3);
  else s = s.replace(/^0+/, '');
  return '+' + (s || d);
}

function normalize(d, plus, hint) {
  let primary = d;
  if (!plus) {
    if (d.startsWith('00')) primary = d.slice(2);
    else if (d.startsWith('011')) primary = d.slice(3);
  }
  const fast = fastPath(primary);
  if (fast !== null) return fast;
  return candidatePath(d, plus, hint);
}

// ---- stdin scan: one number per line, separators ignored ----

const VANITY = '22233344455566677778889999'; // ABC2 DEF3 ... WXYZ9

function unicodeDigit(code) {
  // Common decimal digit blocks -> 0..9, else -1.
  if (code >= 0xff10 && code <= 0xff19) return code - 0xff10; // fullwidth
  if (code >= 0x660 && code <= 0x669) return code - 0x660; // Arabic-Indic
  if (code >= 0x6f0 && code <= 0x6f9) return code - 0x6f0; // Extended Arabic-Indic
  if (code >= 0x966 && code <= 0x96f) return code - 0x966; // Devanagari
  if (code >= 0x9e6 && code <= 0x9ef) return code - 0x9e6; // Bengali
  if (code >= 0xe50 && code <= 0xe59) return code - 0xe50; // Thai
  if (code >= 0x1040 && code <= 0x1049) return code - 0x1040; // Myanmar
  if (code >= 0x17e0 && code <= 0x17e9) return code - 0x17e0; // Khmer
  if (code >= 0x1810 && code <= 0x1819) return code - 0x1810; // Mongolian
  return -1;
}

function main() {
  const input = require('fs').readFileSync(0, 'utf8');
  const out = [];
  let digits = '';
  let plus = false;
  let hint = -1; // digit index of a "(0)" trunk zero, if present
  let skip = false; // inside an extension: ignore to end of line

  const flush = () => {
    if (digits) out.push(normalize(digits, plus, hint));
    digits = '';
    plus = false;
    hint = -1;
    skip = false;
  };

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 48 && code <= 57) { if (!skip) digits += input[i]; continue; }
    if (code === 10) { flush(); continue; } // \n
    if (skip) continue;
    if (code === 43 || code === 0xff0b) { // '+' (also fullwidth)
      if (!digits) plus = true;
      continue;
    }
    if (code === 40) { // '(' : note a "(0)" trunk notation
      let j = i + 1;
      while (input.charCodeAt(j) === 32) j++;
      if (input.charCodeAt(j) === 48) {
        let k = j + 1;
        while (input.charCodeAt(k) === 32) k++;
        if (input.charCodeAt(k) === 41) hint = digits.length;
      }
      continue;
    }
    if ((code === 59 || code === 35) && digits) { skip = true; continue; } // ; #
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      const up = code >= 97 ? code - 32 : code;
      const prev = i > 0 ? input.charCodeAt(i - 1) : 10;
      const prevIsLetter = (prev >= 65 && prev <= 90) || (prev >= 97 && prev <= 122);
      // "ext" / "extension" as its own word starts an extension.
      if (digits && !prevIsLetter && up === 69 &&
          (input.charCodeAt(i + 1) === 120 || input.charCodeAt(i + 1) === 88) &&
          (input.charCodeAt(i + 2) === 116 || input.charCodeAt(i + 2) === 84)) {
        skip = true;
        continue;
      }
      // Standalone "x123" after a complete number is an extension.
      if (up === 88 && digits.length >= 10 && !prevIsLetter) {
        let rest = 0;
        for (let j = i + 1; j < input.length && input.charCodeAt(j) !== 10; j++) {
          const c = input.charCodeAt(j);
          if (c >= 48 && c <= 57) rest++;
        }
        if (rest > 0 && rest <= 6) { skip = true; continue; }
      }
      // Vanity letters inside a number (1-800-FLOWERS). Letters before
      // any digit (tel:, labels) are ignored.
      if (digits) digits += VANITY[up - 65];
      continue;
    }
    if (code > 127) {
      const d = unicodeDigit(code);
      if (d >= 0) digits += d;
    }
    // everything else (space, -, ., /, ), [, ], :, ,, NBSP, dashes) separates
  }
  flush();
  if (out.length) process.stdout.write(out.join('\n') + '\n');
}

main();
