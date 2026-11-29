import { readFileSync } from 'node:fs';
import * as nodeCrypto from 'node:crypto';
import { ESLint, Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import plugin from '../src/index.js';

describe('plugin', () => {
  it('exposes rules with docs urls and both configs', () => {
    expect(Object.keys(plugin.rules).sort()).toEqual([
      'bullmq-require-job-id',
      'require-idempotency',
      'require-raw-body',
      'require-signature-verification',
      'timing-safe-signature-compare',
    ]);
    for (const rule of Object.values(plugin.rules))
      expect(rule.meta?.docs?.url).toMatch(/^https:\/\//);
    expect(plugin.configs.recommended.rules['webhook-safety/require-raw-body']).toBe('error');
    expect(plugin.configs.recommended.rules['webhook-safety/require-idempotency']).toBe('warn');
    expect(Object.values(plugin.configs.strict.rules).every((v) => v === 'error')).toBe(true);
    expect(plugin.configs['legacy-recommended'].plugins).toEqual(['webhook-safety']);
  });

  it('works end to end in a flat config', async () => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [plugin.configs.recommended],
    });
    const [result] = await eslint.lintText(
      `app.use(express.json());
       app.post('/webhook', async (req, res) => {
         const event = stripe.webhooks.constructEvent(req.body, sig, secret);
         await db.credits.increment(event.data.object.userId);
       });`,
    );
    expect(result?.messages.map((m) => m.ruleId)).toEqual([
      'webhook-safety/require-raw-body',
      'webhook-safety/require-idempotency',
    ]);
  });

  it('flat config objects are valid for Linter', () => {
    const linter = new Linter();
    expect(linter.verify('const a = 1;', [plugin.configs.strict])).toEqual([]);
  });

  it('reports the version in package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(plugin.meta.version).toBe(pkg.version);
  });

  it('the timing-safe fix gives the same answer as the comparison it replaces', async () => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [plugin.configs.recommended],
      fix: true,
    });
    const source = `import { createHmac } from 'node:crypto';
export function verify(secret, body, signature) {
  const expected = createHmac('sha256', secret).update(body).digest('hex');
  return expected === signature;
}
`;
    const [result] = await eslint.lintText(source);
    expect(result?.output).toContain(
      'timingSafeEqual(Buffer.from(expected), Buffer.from(signature))',
    );
    const output = result?.output ?? '';
    const body = output.replace(/^import .*\n/, '').replace('export function', 'return function');
    const verify = new Function('createHmac', 'timingSafeEqual', 'Buffer', body)(
      nodeCrypto.createHmac,
      nodeCrypto.timingSafeEqual,
      Buffer,
    ) as (s: string, b: string, sig: unknown) => boolean;
    const good = nodeCrypto.createHmac('sha256', 'k').update('{}').digest('hex');
    expect(verify('k', '{}', good)).toBe(true);
    expect(
      verify(
        'k',
        '{}',
        good.replace(/.$/, (c) => (c === '0' ? '1' : '0')),
      ),
    ).toBe(false);
    expect(verify('k', '{}', good.slice(1))).toBe(false);
    expect(verify('k', '{}', undefined)).toBe(false);
    expect(verify('k', '{}', [good])).toBe(false);
  });
});
