import type { Rule, Scope } from 'eslint';
import type * as ESTree from 'estree';
import { calleeName, docsUrl, type Node } from '../utils.js';

const CRYPTO = new Set(['crypto', 'node:crypto']);
const EQUALITY = new Set(['===', '!==', '==', '!=']);

/** How this file can reach crypto.timingSafeEqual, and where to add it if it can't yet. */
interface CryptoBinding {
  timingSafeEqual?: string;
  namespace?: string;
  /** Last named import or destructured property to append `timingSafeEqual` after. */
  appendAfter?: ESTree.Node;
}

function requireOf(init: ESTree.Node | null | undefined): string | undefined {
  if (
    init?.type === 'CallExpression' &&
    init.callee.type === 'Identifier' &&
    init.callee.name === 'require' &&
    init.arguments[0]?.type === 'Literal' &&
    typeof init.arguments[0].value === 'string'
  ) {
    return init.arguments[0].value;
  }
  return undefined;
}

function cryptoBinding(program: ESTree.Program): CryptoBinding {
  const b: CryptoBinding = {};
  for (const stmt of program.body) {
    if (stmt.type === 'ImportDeclaration' && CRYPTO.has(String(stmt.source.value))) {
      for (const s of stmt.specifiers) {
        if (s.type === 'ImportSpecifier') {
          const name =
            s.imported.type === 'Identifier' ? s.imported.name : String(s.imported.value);
          if (name === 'timingSafeEqual') b.timingSafeEqual = s.local.name;
          b.appendAfter = s;
        } else {
          b.namespace = s.local.name;
        }
      }
    }
    if (stmt.type !== 'VariableDeclaration') continue;
    for (const d of stmt.declarations) {
      if (!CRYPTO.has(requireOf(d.init) ?? '')) continue;
      if (d.id.type === 'Identifier') b.namespace = d.id.name;
      if (d.id.type === 'ObjectPattern') {
        for (const p of d.id.properties) {
          if (p.type !== 'Property' || p.key.type !== 'Identifier') continue;
          if (p.key.name === 'timingSafeEqual' && p.value.type === 'Identifier') {
            b.timingSafeEqual = p.value.name;
          }
          b.appendAfter = p;
        }
      }
    }
  }
  return b;
}

const isDigestCall = (n: ESTree.Node): boolean =>
  n.type === 'CallExpression' && calleeName(n) === 'digest';

/** `digest('hex')` and friends return a string. `digest()` returns a Buffer, which `===` never equals a header. */
const isStringDigestCall = (n: ESTree.Node): boolean =>
  isDigestCall(n) &&
  n.type === 'CallExpression' &&
  n.arguments[0]?.type === 'Literal' &&
  typeof n.arguments[0].value === 'string';

/** A reference that can be read more than once without side effects: `a`, `a.b`, `req.headers['x-sig']`. */
function isPure(n: ESTree.Node): boolean {
  if (n.type === 'Identifier') return true;
  if (n.type === 'MemberExpression' && n.object.type !== 'Super') {
    return isPure(n.object) && (!n.computed || n.property.type === 'Literal');
  }
  return false;
}

function variableOf(context: Rule.RuleContext, id: ESTree.Identifier): Scope.Variable | undefined {
  let scope: Scope.Scope | null = context.sourceCode.getScope(id);
  while (scope) {
    const v = scope.set.get(id.name);
    if (v) return v;
    scope = scope.upper;
  }
  return undefined;
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: {
      description: 'Require a constant-time comparison for HMAC webhook signatures',
      recommended: true,
      url: docsUrl('timing-safe-signature-compare'),
    },
    schema: [],
    messages: {
      unsafe:
        "Comparing an HMAC digest with '{{op}}' stops at the first different character, so response times leak how much of a forged signature is right. Use crypto.timingSafeEqual on equal-length buffers.",
    },
  },
  create(context) {
    let crypto: CryptoBinding = {};
    const src = context.sourceCode;

    const digestInit = (n: ESTree.Node): ESTree.Node | null => {
      if (isDigestCall(n)) return n;
      if (n.type !== 'Identifier') return null;
      const def = variableOf(context, n)?.defs[0];
      const init = def?.node.type === 'VariableDeclarator' ? def.node.init : null;
      return init && isDigestCall(init) ? init : null;
    };
    const isDigest = (n: ESTree.Node): boolean => digestInit(n) !== null;

    return {
      Program(program) {
        crypto = cryptoBinding(program);
      },
      BinaryExpression(node) {
        if (!EQUALITY.has(node.operator)) return;
        const left = node.left as ESTree.Expression;
        const right = node.right;
        const leftDigest = isDigest(left);
        const rightDigest = isDigest(right);
        if (!leftDigest && !rightDigest) return;
        // `digest === undefined`, `sig === ''` and similar guards are not signature checks.
        const other = leftDigest ? right : left;
        if (other.type === 'Literal' || (other.type === 'Identifier' && other.name === 'undefined'))
          return;

        const digestCall = digestInit(leftDigest ? left : right);
        const canFix =
          !!digestCall &&
          isStringDigestCall(digestCall) &&
          isPure(left) &&
          isPure(right) &&
          (crypto.timingSafeEqual !== undefined ||
            crypto.namespace !== undefined ||
            crypto.appendAfter !== undefined);

        context.report({
          node,
          messageId: 'unsafe',
          data: { op: node.operator },
          fix: canFix
            ? (f) => {
                const teq =
                  crypto.timingSafeEqual ??
                  (crypto.namespace ? `${crypto.namespace}.timingSafeEqual` : 'timingSafeEqual');
                const a = src.getText(left);
                const b = src.getText(right);
                const guards = [
                  ...(leftDigest ? [] : [`typeof ${a} === 'string'`]),
                  ...(rightDigest ? [] : [`typeof ${b} === 'string'`]),
                  `Buffer.byteLength(${a}) === Buffer.byteLength(${b})`,
                  `${teq}(Buffer.from(${a}), Buffer.from(${b}))`,
                ].join(' && ');
                const negate = node.operator.startsWith('!');
                const fixes = [f.replaceText(node, negate ? `!(${guards})` : `(${guards})`)];
                if (!crypto.timingSafeEqual && !crypto.namespace && crypto.appendAfter) {
                  fixes.push(f.insertTextAfter(crypto.appendAfter, ', timingSafeEqual'));
                }
                return fixes;
              }
            : null,
        });
      },
    };
  },
};

export default rule;
