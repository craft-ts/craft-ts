import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftUse } from './craft-use';
import { CraftPrimitiveRegistry } from './craft-primitive-registry';
import { setupCraftServiceTest } from './setup-craft-service-test';
import {
  captureCraftTransferSnapshot,
  primeCraftTransferSnapshot,
  serializeCraftTransferSnapshot,
} from './craft-transfer-snapshot';
import {
  createCraftSecurityPolicy,
  type CraftTransferPolicy,
} from './craft-security';

type CraftTransferPolicyInput = Partial<CraftTransferPolicy>;

describe('Craft transfer snapshots', () => {
  afterEach(() => vi.restoreAllMocks());

  it('captures state and query metadata and serializes script text safely', () => {
    const { injector } = setupCraftServiceTest();
    const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
    registry.register('component:App / state:message', {
      kind: 'state',
      name: 'message',
      hostTags: ['component:App'],
      read: () => '</script><script>alert("x")</script>\u2028',
      write: () => undefined,
    });
    registry.register('component:App / query:users', {
      kind: 'query',
      name: 'users',
      hostTags: ['component:App'],
      read: () => [{ id: 42 }],
      write: () => undefined,
      status: () => 'error',
      error: () => new TypeError('network failed'),
    });

    const snapshot = captureCraftTransferSnapshot(registry);
    expect(Object.values(snapshot.values)).toEqual([
      '</script><script>alert("x")</script>\u2028',
    ]);
    expect(Object.values(snapshot.queries)).toEqual([
      {
        status: 'error',
        value: [{ id: 42 }],
        error: { name: 'TypeError', message: 'network failed' },
      },
    ]);

    const serialized = serializeCraftTransferSnapshot(snapshot);
    expect(serialized).not.toContain('<');
    expect(serialized).not.toContain('>');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(serialized)).toEqual(snapshot);
  });

  it('primes primitives that register after the browser reads the snapshot', () => {
    const { injector } = setupCraftServiceTest();
    const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
    let restored: unknown;
    primeCraftTransferSnapshot(registry, {
      version: 1,
      values: { 'component:App / state:count#1': 42 },
      queries: {},
    });

    registry.register('component:App / state:count', {
      kind: 'state',
      name: 'count',
      hostTags: ['component:App'],
      read: () => restored,
      write: (value) => {
        restored = value;
      },
    });

    expect(restored).toBe(42);
  });

  it('rejects cycles and non-plain transferable values', () => {
    const cycle: { self?: unknown } = {};
    cycle.self = cycle;
    const { injector } = setupCraftServiceTest();
    const cyclicRegistry = injector.run(() =>
      craftUse(CraftPrimitiveRegistry()),
    );
    cyclicRegistry.register('state:cycle', {
      kind: 'state',
      name: 'cycle',
      hostTags: [],
      read: () => cycle,
      write: () => undefined,
    });

    expect(() => captureCraftTransferSnapshot(cyclicRegistry)).toThrow(
      'contains a cycle',
    );

    const { injector: classRegistryInjector } = setupCraftServiceTest();
    const classRegistry = classRegistryInjector.run(() =>
      craftUse(CraftPrimitiveRegistry()),
    );
    classRegistry.register('state:date', {
      kind: 'state',
      name: 'date',
      hostTags: [],
      read: () => new Date(),
      write: () => undefined,
    });
    expect(() => captureCraftTransferSnapshot(classRegistry)).toThrow(
      'plain objects and arrays',
    );
  });

  it('matches an allowlist entry whatever ordinals it was written with', () => {
    const registry = registryOf(
      'component:App#2 / route:data#34 / query:users#1',
      'component:App#2 / route:data#34 / state:draft#1',
    );
    for (const entry of [
      'component:App#6 / route:data#33 / query:users#1',
      'component:App / route:data / query:users',
    ]) {
      const snapshot = captureCraftTransferSnapshot(registry, {
        policy: { mode: 'allowlist', allow: [entry] },
      });
      expect(Object.keys(snapshot.queries)).toEqual([
        'component:App#2 / route:data#34 / query:users#1',
      ]);
      expect(snapshot.values).toEqual({});
    }
  });

  it('warns once when a listed name is rendered under another path', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = registryOf(
      'component:App#2 / component:Shell#3 / query:users#1',
    );
    const policy = {
      mode: 'allowlist',
      allow: ['component:App#2 / query:users#1'],
    } as const;

    const snapshot = captureCraftTransferSnapshot(registry, { policy });
    captureCraftTransferSnapshot(registry, { policy });

    expect(snapshot.queries).toEqual({});
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(
      'CRAFT_TRANSFER_ALLOWLIST_UNMATCHED',
    );
    expect(warn.mock.calls[0][0]).toContain(
      'replace the entry with "component:App / component:Shell / query:users"',
    );
  });

  it('stays silent when nothing was meant to travel', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = registryOf('component:App#2 / state:draft#1');
    const elsewhere = ['component:App / route:data / query:users'];

    for (const policy of [
      { mode: 'deny', allow: elsewhere },
      { mode: 'legacy', allow: elsewhere },
      { mode: 'allowlist' },
      { mode: 'allowlist', allow: [] },
      // Another page of the same application: the entry is simply not here.
      { mode: 'allowlist', allow: elsewhere },
      { mode: 'allowlist', allow: ['component:App / state:draft'] },
    ] as const) {
      captureCraftTransferSnapshot(registry, { policy });
    }

    expect(warn).not.toHaveBeenCalled();
  });

  it('never guesses between repeated instances', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = registryOf(
      'component:List#1 / component:Row#2 / state:label#1',
      'component:List#1 / component:Row#3 / state:label#1',
    );
    const capture = (entry: string) =>
      Object.keys(
        captureCraftTransferSnapshot(registry, {
          policy: { mode: 'allowlist', allow: [entry] },
        }).values,
      );

    expect(capture('component:List / component:Row / state:label')).toEqual([]);
    expect(warn.mock.calls[0]?.[0]).toContain('matches several instances');
    expect(
      capture('component:List#1 / component:Row#3 / state:label#1'),
    ).toEqual(['component:List#1 / component:Row#3 / state:label#1']);
  });
});

function registryOf(...addresses: readonly string[]) {
  const { injector } = setupCraftServiceTest();
  const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
  for (const address of addresses) {
    const base = address.replace(/#\d+$/, '');
    registry.register(base, {
      kind: base.includes('query:') ? 'query' : 'state',
      name: base.slice(base.lastIndexOf(':') + 1),
      hostTags: base.split(' / ').slice(0, -1),
      read: () => address,
      write: () => undefined,
    });
  }
  return registry;
}

describe('Craft transfer redaction', () => {
  afterEach(() => vi.restoreAllMocks());

  const capture = (
    registry: ReturnType<typeof holding>,
    transfer: CraftTransferPolicyInput = {},
  ) =>
    captureCraftTransferSnapshot(registry, {
      policy: createCraftSecurityPolicy({
        transfer: { mode: 'legacy', ...transfer },
      }).transfer,
    }).values;

  it('keeps redacting when the ordinals of an address change', () => {
    const registry = holding({
      'component:App#6 / state:user#2': { email: 'ada@example.com', id: 1 },
    });

    const values = capture(registry, {
      redact: {
        // Written against the render the author read, with other ordinals.
        'component:App#2 / state:user#1': (value) => ({
          ...(value as object),
          email: undefined,
        }),
      },
    });

    expect(JSON.stringify(values)).not.toContain('ada@example.com');
  });

  it('keeps a `__proto__` key as data, never as a prototype — devalue, seroval', () => {
    const registry = holding({
      'component:App#1 / state:user#1': JSON.parse(
        '{"__proto__":{"admin":true},"name":"Ada"}',
      ),
    });

    const [value] = Object.values(capture(registry)) as object[];

    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(Object.keys(value)).toEqual(['__proto__', 'name']);
  });

  it('redacts every instance of a declaration and tells them apart', () => {
    const registry = holding({
      'component:Row#2 / state:note#1': 'private 2',
      'component:Row#3 / state:note#1': 'private 3',
    });
    const seen: string[] = [];

    const values = capture(registry, {
      redact: {
        'component:Row / state:note': (_value, instanceAddress) => {
          seen.push(instanceAddress);
          return '***';
        },
      },
    });

    expect(Object.values(values)).toEqual(['***', '***']);
    expect(seen).toEqual([
      'component:Row#2 / state:note#1',
      'component:Row#3 / state:note#1',
    ]);
  });

  it('warns once when a redactor misses a primitive that travels', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = holding({
      'component:App#2 / component:Shell#3 / state:user#1': 'ada',
    });
    const redact = { 'component:App / state:user': () => undefined };

    capture(registry, { redact });
    capture(registry, { redact });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('CRAFT_TRANSFER_REDACT_UNMATCHED');
    expect(warn.mock.calls[0][0]).toContain(
      'replace the key with "component:App / component:Shell / state:user"',
    );
  });

  it('stays silent when nothing at risk is left unredacted', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = holding({ 'component:App#2 / state:draft#1': 'd' });
    const redact = { 'component:Other / state:user': () => undefined };

    capture(registry, { redact });
    // Same name, but it stays on the server: nothing can leak.
    captureCraftTransferSnapshot(registry, {
      policy: {
        mode: 'allowlist',
        allow: [],
        redact: { 'component:Other / state:draft': () => undefined },
      },
    });

    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses the former function form instead of ignoring it', () => {
    const redact = (() => undefined) as never;

    expect(() => createCraftSecurityPolicy({ transfer: { redact } })).toThrow(
      'CRAFT_SECURITY_POLICY_INVALID',
    );
    expect(() =>
      captureCraftTransferSnapshot(holding({}), {
        policy: { mode: 'legacy', redact },
      }),
    ).toThrow('CRAFT_SECURITY_POLICY_INVALID');
  });

  // Real addresses end in "#n", which hid the name from the built-in filter.
  it('drops a primitive with a sensitive name from a real address', () => {
    const registry = holding({
      'component:App#2 / state:token#1': 's3cr3t-a',
      'state:password / state:password#1': 's3cr3t-b',
      'component:App#2 / state:title#1': 'hello',
    });

    expect(Object.values(capture(registry))).toEqual(['hello']);
  });

  it('says so when the built-in filter withholds a listed primitive', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = holding({ 'component:App#2 / state:session#1': 'abc' });

    const { values } = captureCraftTransferSnapshot(registry, {
      policy: {
        mode: 'allowlist',
        allow: ['component:App / state:session'],
      },
    });

    expect(values).toEqual({});
    expect(warn.mock.calls[0]?.[0]).toContain(
      'CRAFT_TRANSFER_SENSITIVE_WITHHELD',
    );
  });
});

function registryOfQuery(value: unknown) {
  const { injector } = setupCraftServiceTest();
  const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
  registry.register('query:profile', {
    kind: 'query',
    name: 'profile',
    hostTags: [],
    read: () => value,
    write: () => undefined,
    status: () => 'resolved',
  });
  return registry;
}

function holding(values: Record<string, unknown>) {
  const { injector } = setupCraftServiceTest();
  const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
  for (const [address, value] of Object.entries(values)) {
    const base = address.replace(/#\d+$/, '');
    registry.register(base, {
      kind: 'state',
      name: base.slice(base.lastIndexOf(':') + 1),
      hostTags: base.split(' / ').slice(0, -1),
      read: () => value,
      write: () => undefined,
    });
  }
  return registry;
}

describe('Craft transfer of repeated instances', () => {
  it('tells the browser about the rows it sends nothing for', async () => {
    const address = (n: number) => `component:Row#${n} / state:label#1`;
    const snapshot = captureCraftTransferSnapshot(
      registryOf(address(3), address(4)),
      { policy: { mode: 'allowlist', allow: [address(4)] } },
    );

    expect(snapshot.values).toEqual({ [address(4)]: address(4) });
    expect(snapshot.untransferred).toEqual([address(3)]);
    expect(() =>
      primeCraftTransferSnapshot(registryOf(), {
        ...snapshot,
        untransferred: ['not an address'],
      }),
    ).toThrow('CRAFT_TRANSFER_SNAPSHOT_INVALID');

    // The browser draws 4 for what was the server's row 3.
    const browser = registryOf();
    primeCraftTransferSnapshot(browser, snapshot);
    let value = 'initial';
    for (const n of [4, 5]) {
      browser.register(address(n).replace(/#\d+$/, ''), {
        kind: 'state',
        name: 'label',
        hostTags: [`component:Row#${n}`],
        read: () => value,
        write: (next) => {
          if (n === 4) value = next as string;
        },
      });
    }
    await Promise.resolve();

    expect(value).toBe('initial');
  });
});

/**
 * The verdict of the built-in filter, name by name. Changing what it recognises
 * means changing a line here: it cannot happen as a side effect of a pattern.
 */
const WITHHELD: readonly (readonly [name: string, why: string])[] = [
  // Already recognised before camelCase names were: they must stay so.
  ['token', 'bearer value'],
  ['password', 'password'],
  ['pass', 'password, when it is the whole word of the name'],
  ['secret', 'secret'],
  ['apiKey', 'API key'],
  ['api_key', 'API key'],
  ['privateKey', 'private key'],
  ['authorization', 'Authorization header'],
  ['cookie', 'cookie string'],
  ['session', 'session object, bare'],
  ['session_id', 'recognised so far: nothing that was kept starts to travel'],
  ['access_token', 'authentication token'],
  // Tokens
  ['accessToken', 'authentication token'],
  ['refreshToken', 'authentication token, long-lived'],
  ['authToken', 'authentication token'],
  ['idToken', 'identity token, a signed credential'],
  ['sessionToken', 'what authenticates a session, unlike its id'],
  ['csrfToken', 'anti-forgery token, bound to one user'],
  ['resetToken', 'password reset token'],
  ['auth.token', 'authentication token, dotted'],
  ['GITHUB_TOKEN', 'environment style'],
  ['tokenValue', 'the value of a token is the token'],
  // Plural tokens only when a word says they authenticate.
  ['authTokens', 'authentication tokens'],
  ['accessTokens', 'authentication tokens'],
  ['refreshTokens', 'authentication tokens'],
  // Passwords
  ['userPassword', 'password'],
  ['newPassword', 'password typed in a form'],
  ['confirmPassword', 'password typed in a form'],
  ['password2', 'password typed twice'],
  ['passwords', 'the fields of a change-password form'],
  ['passwordHash', 'can be cracked offline'],
  ['passwordConfirmation', 'password typed in a form'],
  ['userPwd', 'usual abbreviation'],
  ['passwd', 'usual abbreviation'],
  ['passcode', 'password by another name'],
  // Secrets, keys and credentials
  ['clientSecret', 'OAuth client secret'],
  ['secrets', 'a map of secrets'],
  ['secretAnswer', 'the answer to a recovery question'],
  ['secretKey', 'signing secret'],
  ['secretAccessKey', 'cloud provider secret'],
  ['signingKey', 'signing secret'],
  ['encryptionKey', 'encryption secret'],
  ['apiKeys', 'API keys'],
  ['APIKey', 'API key, acronym casing'],
  ['jwt', 'signed credential'],
  ['userJWT', 'signed credential'],
  ['credential', 'signed credential of identity providers'],
  ['credentials', 'login and password, or keys'],
  ['sessionCookie', 'what authenticates a session'],
  ['proxyAuthorization', 'Proxy-Authorization header'],
  ['authorizationHeader', 'Authorization header'],
];

const SENT: readonly (readonly [name: string, why: string])[] = [
  // Sessions: an identifier or a domain object, not the credential itself.
  ['sessionId', 'opaque identifier, used in routes and recordings'],
  ['sessionIds', 'opaque identifiers'],
  ['userSession', 'domain object; its token fields are filtered one by one'],
  ['currentSession', 'domain object: recording, course, game…'],
  ['sessions', 'a list of sessions'],
  ['sessionKey', 'usually the key of a storage entry'],
  // Tokens that authenticate nobody.
  ['tokens', 'design tokens, lexer tokens, LLM usage'],
  ['designTokens', 'design system'],
  ['maxTokens', 'LLM setting'],
  ['colorToken', 'design system'],
  ['designTokenValue', 'design system'],
  ['nextPageToken', 'pagination cursor the browser sends back'],
  ['continuationToken', 'pagination cursor'],
  ['cancellationToken', 'cancellation handle'],
  // A word about a secret is not the secret.
  ['tokenId', 'identifier of a token'],
  ['tokenExpiresAt', 'date'],
  ['tokenCount', 'number of tokens'],
  ['passwordPolicy', 'rules shown to the user'],
  ['passwordStrength', 'score'],
  ['secretQuestion', 'the question is shown to the user'],
  ['cookieConsent', 'consent choice'],
  ['cookies', 'often consent categories: too ambiguous'],
  ['credentialId', 'identifier of a credential'],
  // Homonyms.
  ['boardingPass', 'a document'],
  ['passKey', 'WebAuthn: the server side holds no secret'],
  ['passengers', 'unrelated word'],
  ['publicKey', 'public by definition'],
  ['accessKey', 'keyboard shortcut attribute'],
  ['idempotencyKey', 'request identifier'],
  ['paymentAuthorization', 'business record'],
  ['author', 'unrelated word'],
  // Known misses: transfer.allow and transfer.redact decide for these.
  ['userPass', 'ambiguous with boardingPass'],
  ['accesstoken', 'no word boundary to read'],
  ['otp', 'not recognised'],
  ['pin', 'ambiguous with a map pin'],
];

const LEAK = 'LEAKED-VALUE';

// A fresh `redact` per capture: each test sees its warnings printed again.
const transferred = (values: Record<string, unknown>) =>
  captureCraftTransferSnapshot(holding(values), {
    policy: createCraftSecurityPolicy({
      transfer: { mode: 'legacy', redact: {} },
    }).transfer,
  }).values;

describe('Craft transfer built-in filter on names', () => {
  afterEach(() => vi.restoreAllMocks());

  const spyWarn = () =>
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  it.each(WITHHELD)('withholds the primitive %s (%s)', (name) => {
    const warn = spyWarn();

    expect(
      transferred({ [`component:App#2 / state:${name}#1`]: LEAK }),
    ).toEqual({});
    expect(warn.mock.calls).toEqual([
      [expect.stringContaining('CRAFT_TRANSFER_SENSITIVE_WITHHELD')],
    ]);
    expect(warn.mock.calls[0][0]).toContain(`state:${name}`);
    expect(warn.mock.calls[0][0]).not.toContain(LEAK);
  });

  // An object sent with a hole looks complete to the browser, which then does
  // not load it again: the whole primitive stays on the server.
  it.each(WITHHELD)('withholds a primitive holding the key %s (%s)', (name) => {
    const warn = spyWarn();

    const values = transferred({
      'component:App#2 / state:user#1': { id: 1, list: [{ [name]: LEAK }] },
    });

    expect(values).toEqual({});
    expect(warn.mock.calls).toEqual([
      [expect.stringContaining('CRAFT_TRANSFER_SENSITIVE_WITHHELD')],
    ]);
    expect(warn.mock.calls[0][0]).toContain(`key "${name}"`);
    expect(warn.mock.calls[0][0]).not.toContain(LEAK);
  });

  it.each(SENT)('sends the primitive and the key %s (%s)', (name) => {
    const warn = spyWarn();

    const values = transferred({
      [`component:App#2 / state:${name}#1`]: 'public',
      'component:App#2 / state:user#1': { [name]: 'public' },
    });

    expect(Object.values(values)).toEqual(['public', { [name]: 'public' }]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('lets a boolean or null travel under a camelCase name', () => {
    const warn = spyWarn();

    const values = transferred({
      'component:App#2 / state:showPassword#1': true,
      'component:App#2 / state:accessToken#1': null,
      'component:App#2 / state:form#1': { hasSecret: false, authToken: null },
    });

    expect(Object.values(values)).toEqual([
      true,
      null,
      { hasSecret: false, authToken: null },
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('says so for a camelCase primitive listed in transfer.allow', () => {
    const warn = spyWarn();
    const policy = {
      mode: 'allowlist',
      allow: ['component:App / state:accessToken'],
    } as const;
    const registry = holding({ 'component:App#2 / state:accessToken#1': LEAK });

    expect(captureCraftTransferSnapshot(registry, { policy }).values).toEqual(
      {},
    );
    captureCraftTransferSnapshot(registry, { policy });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(
      'CRAFT_TRANSFER_SENSITIVE_WITHHELD',
    );
    expect(warn.mock.calls[0][0]).toContain('is listed in transfer.allow');
  });

  it('warns once for a server that builds its policy at each request', () => {
    const warn = spyWarn();

    for (let request = 0; request < 2; request++) {
      captureCraftTransferSnapshot(
        holding({ 'component:Server#2 / state:user#1': { authToken: LEAK } }),
        {
          policy: createCraftSecurityPolicy({ transfer: { mode: 'legacy' } })
            .transfer,
        },
      );
    }

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('primes nothing from an object holding a withheld key', () => {
    spyWarn();
    const snapshot = captureCraftTransferSnapshot(
      holding({
        'component:App#2 / state:user#1': { id: 1, accessToken: LEAK },
      }),
    );
    const browser = holding({});
    let restored: unknown = 'initial';
    primeCraftTransferSnapshot(browser, snapshot);
    browser.register('component:App / state:user', {
      kind: 'state',
      name: 'user',
      hostTags: ['component:App'],
      read: () => restored,
      write: (value) => {
        restored = value;
      },
    });

    expect(snapshot.values).toEqual({});
    expect(restored).toBe('initial');
  });

  it('sends no query status for a value holding a withheld key', () => {
    const warn = spyWarn();
    const snapshot = captureCraftTransferSnapshot(
      registryOfQuery({ user: { id: 1 }, refreshToken: LEAK, password: LEAK }),
    );

    expect(snapshot).toEqual({ version: 1, values: {}, queries: {} });
    // Every key to rename is named, not only the first one.
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('key "refreshToken" of "query:profile"'),
      expect.stringContaining('key "password" of "query:profile"'),
    ]);
  });

  it('judges a delimited key by its name alone, unless nothing would be sent', () => {
    spyWarn();

    expect(
      transferred({ 'component:App#2 / state:form#1': { token: null } }),
    ).toEqual({});
    expect(
      Object.values(
        transferred({
          'component:App#2 / state:form#1': { id: 1, token: undefined },
        }),
      ),
    ).toEqual([{ id: 1, token: undefined }]);
  });

  it('does not let a redactor bring back a withheld primitive', () => {
    spyWarn();

    expect(
      captureCraftTransferSnapshot(
        holding({
          'component:App#2 / state:account#1': { id: 1, accessToken: LEAK },
        }),
        {
          policy: createCraftSecurityPolicy({
            transfer: {
              mode: 'legacy',
              redact: { 'component:App / state:account': () => ({ id: 1 }) },
            },
          }).transfer,
        },
      ).values,
    ).toEqual({});
  });

  it('says so when a host name withholds everything under it', () => {
    const warn = spyWarn();

    expect(
      transferred({ 'component:password-reset / state:email#1': 'a@b.c' }),
    ).toEqual({});
    expect(warn.mock.calls[0]?.[0]).toContain(
      'CRAFT_TRANSFER_SENSITIVE_WITHHELD',
    );
  });
});
