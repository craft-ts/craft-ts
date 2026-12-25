/**
 * What the insertions composed on one indexed query declare about the lifetime
 * of its entries. `insertQueryCache({ gcTime })` and `insertCumulativePages`
 * cannot coexist, whichever is composed first: each records its side here, and
 * the second one to be built refuses the composition.
 */
type QueryCachePolicy = { finiteGcTime: boolean; cumulative: boolean };

const policies = new WeakMap<object, QueryCachePolicy>();

function policyOf(register: object): QueryCachePolicy {
  let policy = policies.get(register);
  if (!policy) {
    policy = { finiteGcTime: false, cumulative: false };
    policies.set(register, policy);
  }
  return policy;
}

export function ɵdeclareFiniteGcTime(register: object): void {
  const policy = policyOf(register);
  if (policy.cumulative) throw new TypeError(gcTimeRefusal('insertQueryCache'));
  policy.finiteGcTime = true;
}

/**
 * Carried by the params of an identified query that cannot be written (a
 * state, a function, a generator): calling it gives a writable view of them,
 * whose writes hold until the params themselves change. The query pays for that
 * view only when `insertCumulativePages` asks for it.
 */
export const ɵWRITABLE_PARAMS_VIEW: unique symbol = Symbol(
  'craft.writableParamsView',
);

export function ɵdeclareCumulativePages(register: object): void {
  const policy = policyOf(register);
  if (policy.finiteGcTime) {
    throw new TypeError(gcTimeRefusal('insertCumulativePages'));
  }
  policy.cumulative = true;
}

function gcTimeRefusal(builtLast: string): string {
  return (
    `${builtLast}: insertCumulativePages cannot be composed with a finite ` +
    'insertQueryCache({ gcTime }). In cumulative pagination every page but ' +
    'the selected one is unselected, so gcTime would destroy the pages on ' +
    'screen. Remove gcTime (keep staleTime if needed): the extent is already ' +
    'bounded by the pages the user asked for.'
  );
}
