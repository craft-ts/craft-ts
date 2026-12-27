import {
  type CraftServiceProvider,
  ɵcraftValueService,
  ɵresolveOptionalService,
  ɵSERVICE_NOT_FOUND,
} from './craft-service';
import { parseResourceOriginPattern } from './craft-resource-origin';
import { getCurrentCraftInjector } from './host/craft-injector';

/**
 * Rewrites the value of one primitive before it is written into the HTML.
 * Returning `undefined` keeps the primitive on the server. `instanceAddress`
 * carries the `#n` ordinals of this render: it tells two instances apart, but
 * it is not an identity to compare with an address written in source code.
 */
export type CraftTransferRedactor = (
  value: unknown,
  instanceAddress: string,
) => unknown;

export type CraftTransferPolicy = Readonly<{
  /**
   * `deny` ne transfère rien, `allowlist` transfère les adresses déclarées,
   * `legacy` transfère tout ce qui est sérialisable — uniquement pour migrer
   * une application existante, et signalé par `craft security check`.
   */
  mode: 'allowlist' | 'deny' | 'legacy';
  /**
   * Addresses to transfer. Their `#n` creation ordinals are not significant:
   * an entry names the one primitive with that host chain and name. When
   * several instances share them, only an exact address is transferred.
   */
  allow?: readonly string[];
  /**
   * Redactors by address. The `#n` ordinals of a key are not significant: a
   * redactor applies to every primitive with that host chain and name.
   */
  redact?: Readonly<Record<string, CraftTransferRedactor>>;
  maxBytes?: number;
  maxDepth?: number;
}>;

export type CraftSecurityPolicy = Readonly<{
  ssr: Readonly<{
    timeoutMs: number;
    maxHtmlBytes: number;
    sourceTimeoutMs: number;
  }>;
  dom: Readonly<{
    allowUnsafeHtml: boolean;
    allowStyleValues: boolean;
    /**
     * Lets `<img src>`, and nothing else, take a `blob:` URL or a base64
     * `data:` URL of a raster image (png, jpeg, gif, webp, avif). Closed by
     * default. What a `blob:` URL holds cannot be checked: only create one
     * from a file whose type you accepted.
     */
    allowLocalImages: boolean;
    /**
     * Origins a resource URL (src, poster, srcset…) may point to, compared
     * exactly. `https://*.example.com[:port]` covers every subdomain, not
     * `example.com` itself, and only for passive resources (images, media,
     * `url()` of a style): a script or a frame needs its exact origin.
     */
    allowedResourceOrigins: readonly string[];
    /** Schemes accepted for navigation URLs, beyond relative ones. */
    allowedUrlSchemes: readonly string[];
  }>;
  transport: Readonly<{
    maxBodyBytes: number;
    maxOutputBytes: number;
    timeoutMs: number;
  }>;
  transfer: CraftTransferPolicy;
}>;

export type CraftSecurityPolicyInput = Readonly<{
  ssr?: Partial<CraftSecurityPolicy['ssr']>;
  dom?: Partial<CraftSecurityPolicy['dom']>;
  transport?: Partial<CraftSecurityPolicy['transport']>;
  transfer?: Partial<CraftTransferPolicy>;
}>;

export const DEFAULT_CRAFT_SECURITY_POLICY: CraftSecurityPolicy = Object.freeze(
  {
    ssr: Object.freeze({
      timeoutMs: 5_000,
      maxHtmlBytes: 2_000_000,
      sourceTimeoutMs: 5_000,
    }),
    dom: Object.freeze({
      allowUnsafeHtml: false,
      allowStyleValues: false,
      allowLocalImages: false,
      allowedResourceOrigins: Object.freeze([]) as readonly string[],
      allowedUrlSchemes: Object.freeze([
        'http:',
        'https:',
        'mailto:',
        'tel:',
      ]) as readonly string[],
    }),
    transport: Object.freeze({
      maxBodyBytes: 1_000_000,
      maxOutputBytes: 1_000_000,
      timeoutMs: 10_000,
    }),
    transfer: Object.freeze({
      mode: 'deny',
      maxBytes: 512_000,
      maxDepth: 20,
    }),
  },
);

/**
 * Merges an app policy without mutating either the defaults or the input.
 * Missing values intentionally retain the restrictive defaults.
 */
export function createCraftSecurityPolicy(
  input: CraftSecurityPolicyInput = {},
): CraftSecurityPolicy {
  const policy = {
    ssr: { ...DEFAULT_CRAFT_SECURITY_POLICY.ssr, ...input.ssr },
    dom: { ...DEFAULT_CRAFT_SECURITY_POLICY.dom, ...input.dom },
    transport: {
      ...DEFAULT_CRAFT_SECURITY_POLICY.transport,
      ...input.transport,
    },
    transfer: { ...DEFAULT_CRAFT_SECURITY_POLICY.transfer, ...input.transfer },
  } satisfies CraftSecurityPolicy;
  validateCraftSecurityPolicy(policy);
  return Object.freeze({
    ...policy,
    ssr: Object.freeze(policy.ssr),
    dom: Object.freeze(policy.dom),
    transport: Object.freeze(policy.transport),
    transfer: Object.freeze(policy.transfer),
  });
}

export function validateCraftSecurityPolicy(policy: CraftSecurityPolicy): void {
  if (!['allowlist', 'deny', 'legacy'].includes(policy.transfer.mode)) {
    throw new CraftSecurityError(
      'CRAFT_SECURITY_POLICY_INVALID',
      'transfer.mode must be allowlist, deny or legacy.',
    );
  }
  ɵassertCraftTransferRedact(policy.transfer.redact);
  for (const entry of policy.dom.allowedResourceOrigins ?? []) {
    if (entry.includes('*') && !parseResourceOriginPattern(entry)) {
      throw new CraftSecurityError(
        'CRAFT_SECURITY_POLICY_INVALID',
        `dom.allowedResourceOrigins: "${entry}" is not a valid pattern. Use https://*.example.com or https://*.example.com:8443, in lowercase.`,
      );
    }
  }
  const positive = (value: number, name: string) => {
    if (!Number.isFinite(value) || value <= 0) {
      throw new CraftSecurityError(
        'CRAFT_SECURITY_POLICY_INVALID',
        `${name} must be a positive finite number.`,
      );
    }
  };
  positive(policy.ssr.timeoutMs, 'ssr.timeoutMs');
  positive(policy.ssr.maxHtmlBytes, 'ssr.maxHtmlBytes');
  positive(policy.ssr.sourceTimeoutMs, 'ssr.sourceTimeoutMs');
  positive(policy.transport.maxBodyBytes, 'transport.maxBodyBytes');
  positive(policy.transport.maxOutputBytes, 'transport.maxOutputBytes');
  positive(policy.transport.timeoutMs, 'transport.timeoutMs');
  if (policy.transfer.maxBytes !== undefined) {
    positive(policy.transfer.maxBytes, 'transfer.maxBytes');
  }
  if (
    policy.transfer.maxDepth !== undefined &&
    (!Number.isInteger(policy.transfer.maxDepth) ||
      policy.transfer.maxDepth < 1)
  ) {
    throw new CraftSecurityError(
      'CRAFT_SECURITY_POLICY_INVALID',
      'transfer.maxDepth must be a positive integer.',
    );
  }
}

/**
 * A redactor the framework cannot read would leave the data it protects in the
 * HTML, so any other shape fails the render, type checks or not.
 *
 * @internal
 */
export function ɵassertCraftTransferRedact(redact: unknown): void {
  if (redact === undefined) return;
  if (
    typeof redact !== 'object' ||
    redact === null ||
    Object.values(redact).some((redactor) => typeof redactor !== 'function')
  ) {
    throw new CraftSecurityError(
      'CRAFT_SECURITY_POLICY_INVALID',
      'transfer.redact must map an address to a redactor: replace `(address, value) => ...` with `{ [address]: (value) => ... }`.',
    );
  }
}

type SecurityPolicyHelper = () => Generator<
  unknown,
  CraftSecurityPolicy,
  unknown
>;
const craftSecurityPolicyService = ɵcraftValueService(
  { name: 'CraftSecurityPolicy', providedIn: 'manuallyProvidedAtRoot' },
  (inputs: { $provided: CraftSecurityPolicy }) => inputs.$provided,
) as unknown as {
  CraftSecurityPolicy: SecurityPolicyHelper;
  provideCraftSecurityPolicy: (value: CraftSecurityPolicy) => unknown;
  CRAFT_SECURITY_POLICY_META_DATA: { inject(): CraftSecurityPolicy };
};

export const CraftSecurityPolicy =
  craftSecurityPolicyService.CraftSecurityPolicy;
export const provideCraftSecurityPolicyService = (
  value: CraftSecurityPolicy,
): unknown => craftSecurityPolicyService.provideCraftSecurityPolicy(value);
/**
 * The policy each injector resolved. The renderer asks for it on every attribute and every
 * resource it sets: about a thousand times per page, for one answer. An injector's providers
 * do not change, so its answer does not.
 */
const policyOfInjector = new WeakMap<object, CraftSecurityPolicy>();

export const ɵinjectCraftSecurityPolicy = (): CraftSecurityPolicy => {
  let injector: object | undefined;
  try {
    injector = getCurrentCraftInjector();
  } catch {
    injector = undefined;
  }
  const known = injector ? policyOfInjector.get(injector) : undefined;
  if (known) return known;
  let policy: CraftSecurityPolicy;
  try {
    // Asked with a fallback: an application rarely provides a policy, and an
    // absence answered with an error costs a stack trace for each injector.
    const provided = ɵresolveOptionalService(
      craftSecurityPolicyService.CRAFT_SECURITY_POLICY_META_DATA,
    );
    policy =
      provided === ɵSERVICE_NOT_FOUND
        ? DEFAULT_CRAFT_SECURITY_POLICY
        : (provided as CraftSecurityPolicy);
  } catch {
    policy = DEFAULT_CRAFT_SECURITY_POLICY;
  }
  if (injector) policyOfInjector.set(injector, policy);
  return policy;
};

export function provideCraftSecurityPolicy(
  input: CraftSecurityPolicyInput,
): CraftServiceProvider {
  return provideCraftSecurityPolicyService(
    createCraftSecurityPolicy(input),
  ) as CraftServiceProvider;
}

type CspNonceHelper = () => Generator<unknown, string, unknown>;
const craftCspNonceService = ɵcraftValueService(
  { name: 'CraftCspNonce', providedIn: 'manuallyProvidedAtRoot' },
  (inputs: { $provided: string }) => inputs.$provided,
) as unknown as {
  CraftCspNonce: CspNonceHelper;
  provideCraftCspNonce: (value: string) => unknown;
  CRAFT_CSP_NONCE_META_DATA: { inject(): string };
};

export const CraftCspNonce = craftCspNonceService.CraftCspNonce;
export const provideCraftCspNonceService =
  craftCspNonceService.provideCraftCspNonce;
export const ɵinjectCraftCspNonce = () => {
  try {
    return craftCspNonceService.CRAFT_CSP_NONCE_META_DATA.inject() as string;
  } catch {
    return null;
  }
};

export function assertCraftCspNonce(nonce: string): string {
  if (!/^[A-Za-z0-9+/_=-]+$/.test(nonce)) {
    throw new CraftSecurityError(
      'CRAFT_CSP_NONCE_INVALID',
      'A CSP nonce must contain only base64 characters.',
    );
  }
  return nonce;
}

export function provideCraftCspNonce(nonce: string): CraftServiceProvider {
  return provideCraftCspNonceService(
    assertCraftCspNonce(nonce),
  ) as CraftServiceProvider;
}

export type CraftSecurityException = Readonly<{
  owner: string;
  reason: string;
  risk: string;
  expires: string;
  ticket?: string;
}>;

export function allowUnsafe(
  capability: string,
  exception: CraftSecurityException,
): CraftSecurityException & { readonly capability: string } {
  if (
    !capability ||
    !exception.owner ||
    !exception.reason ||
    !exception.risk ||
    !/^\d{4}-\d{2}-\d{2}$/.test(exception.expires)
  ) {
    throw new CraftSecurityError(
      'CRAFT_SECURITY_EXCEPTION_INVALID',
      `Invalid exception for "${capability}".`,
    );
  }
  const expires = new Date(`${exception.expires}T23:59:59.999Z`);
  if (Number.isNaN(expires.valueOf())) {
    throw new CraftSecurityError(
      'CRAFT_SECURITY_EXCEPTION_INVALID',
      `Invalid expiration date for "${capability}".`,
    );
  }
  return Object.freeze({ capability, ...exception });
}

export function isCraftSecurityExceptionExpired(
  exception: CraftSecurityException,
  now = new Date(),
): boolean {
  return (
    now.getTime() > new Date(`${exception.expires}T23:59:59.999Z`).getTime()
  );
}

export class CraftSecurityError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
    this.name = 'CraftSecurityError';
  }
}
