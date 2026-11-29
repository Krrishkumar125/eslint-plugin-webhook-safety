# timing-safe-signature-compare

Require a constant-time comparison for HMAC webhook signatures.

💼 `recommended` (error), `strict` (error) · 🔧 fixable with `--fix`

## Why

Providers without an SDK helper (GitHub, Shopify, Razorpay, Slack, Standard Webhooks, your own) leave the check to you:
compute the HMAC of the raw body and compare it with the header. `===` returns as soon as one character differs, so the time it
takes leaks how many leading characters of a forged signature are right. Node's
[`crypto.timingSafeEqual`](https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b) takes the same time for any input of a
given length. It throws when the lengths differ, so the length has to be checked first.

## What it reports

`===`, `!==`, `==` and `!=` where one side is an HMAC digest: a `.digest(...)` call, or a variable assigned from one. Comparisons
with a literal or `undefined` are guards, not signature checks, and are ignored.

[eslint-plugin-security](https://www.npmjs.com/package/eslint-plugin-security)'s `detect-possible-timing-attacks` looks for
variables named exactly `password`, `secret`, `token` and similar, so it misses `expected === signature`. It has no fix.

## Fix

```js
// before
import { createHmac } from 'node:crypto';
const expected = createHmac('sha256', secret).update(raw).digest('hex');
if (expected !== signature) return res.sendStatus(401);

// after --fix (shown formatted)
import { createHmac, timingSafeEqual } from 'node:crypto';
if (
  !(
    typeof signature === 'string' &&
    Buffer.byteLength(expected) === Buffer.byteLength(signature) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
  )
)
  return res.sendStatus(401);
```

The fixed expression gives the same answer as the comparison it replaces, including for a missing header or a header sent twice
(an array), where it is `false` instead of throwing. The test suite runs the fixed code to check this.

`--fix` uses `timingSafeEqual` if it is already imported, `crypto.timingSafeEqual` if `crypto` is imported as a whole, or adds
`timingSafeEqual` to an existing named import or `require` of `crypto`. It does not fix:

- a comparison with an inline `.digest()` call, because an Hmac can only be digested once and the fix reads each side more than
  once. Assign the digest to a variable first;
- a file with no `crypto` import to extend.

## Examples

❌ `if (expected !== req.headers['x-hub-signature-256']) ...` · `return hmac.digest('hex') === sig;`

✅ `timingSafeEqual(Buffer.from(expected), Buffer.from(sig))` after a length check, or the provider's verify function
