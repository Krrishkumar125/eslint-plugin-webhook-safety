import rule from '../src/rules/timing-safe-signature-compare.js';
import { ruleTester } from './helpers.js';

const guard = (a: string, b: string, teq = 'timingSafeEqual') =>
  `typeof ${b} === 'string' && Buffer.byteLength(${a}) === Buffer.byteLength(${b}) && ${teq}(Buffer.from(${a}), Buffer.from(${b}))`;

ruleTester.run('timing-safe-signature-compare', rule, {
  valid: [
    `import { createHmac, timingSafeEqual } from 'node:crypto';
     const expected = createHmac('sha256', secret).update(body).digest('hex');
     if (!timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) throw new Error('bad');`,
    // comparing other strings is not this rule's business
    `if (req.headers['x-event'] === 'push') handle();`,
    `const expected = createHmac('sha256', s).digest('hex'); if (expected === undefined || expected === '') fail();`,
    `const token = getToken(); if (token === header) ok();`,
  ],
  invalid: [
    {
      code: `import { createHmac } from 'node:crypto';
const expected = createHmac('sha256', secret).update(raw).digest('hex');
if (expected !== signature) return res.sendStatus(400);`,
      output: `import { createHmac, timingSafeEqual } from 'node:crypto';
const expected = createHmac('sha256', secret).update(raw).digest('hex');
if (!(${guard('expected', 'signature')})) return res.sendStatus(400);`,
      errors: [{ messageId: 'unsafe', data: { op: '!==' } }],
    },
    {
      code: `import crypto from 'crypto';
const digest = crypto.createHmac('sha256', key).update(body).digest('base64');
const ok = req.headers['x-shopify-hmac-sha256'] === digest;`,
      output: `import crypto from 'crypto';
const digest = crypto.createHmac('sha256', key).update(body).digest('base64');
const ok = (typeof req.headers['x-shopify-hmac-sha256'] === 'string' && Buffer.byteLength(req.headers['x-shopify-hmac-sha256']) === Buffer.byteLength(digest) && crypto.timingSafeEqual(Buffer.from(req.headers['x-shopify-hmac-sha256']), Buffer.from(digest)));`,
      errors: [{ messageId: 'unsafe' }],
    },
    {
      code: `const { createHmac, timingSafeEqual: tse } = require('crypto');
function verify(sig, body) {
  const mac = createHmac('sha256', SECRET).update(body).digest('hex');
  return mac == sig;
}`,
      output: `const { createHmac, timingSafeEqual: tse } = require('crypto');
function verify(sig, body) {
  const mac = createHmac('sha256', SECRET).update(body).digest('hex');
  return (${guard('mac', 'sig', 'tse')});
}`,
      errors: [{ messageId: 'unsafe', data: { op: '==' } }],
    },
    {
      // digest() can run only once per Hmac, so an inline call is reported without a fix
      code: `import { createHmac } from 'crypto';
if (createHmac('sha256', k).update(b).digest('hex') !== sig) fail();`,
      output: null,
      errors: [{ messageId: 'unsafe' }],
    },
    {
      // digest() with no encoding is a Buffer, so the fix would change the result: report only
      code: `import { createHmac } from 'node:crypto';
const expected = createHmac('sha256', secret).update(raw).digest();
if (expected !== signature) fail();`,
      output: null,
      errors: [{ messageId: 'unsafe' }],
    },
    {
      // no crypto import to extend: report only
      code: `const expected = hmac.digest('hex'); if (expected === sig) ok();`,
      output: null,
      errors: [{ messageId: 'unsafe' }],
    },
  ],
});
