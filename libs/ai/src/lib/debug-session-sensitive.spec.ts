// @vitest-environment jsdom
/**
 * The verdict of each name for each filter between an application and its
 * recording, or the AI agent. A change of verdict has to be written here.
 *
 * The names and their reasons are those of the SSR transfer
 * (`libs/core/src/lib/craft-transfer-snapshot.spec.ts`); the first test fails
 * when the two lists drift apart.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  afterEach,
  assert,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { isSensitiveControl } from '@craft-ts/core/devtools';
import { connectDebugSessionFetchCapture } from './debug-session-fetch-capture';
import { connectDebugSessionFormCapture } from './debug-session-form-capture';
import { redactBrowserStorageSnapshotForArchive } from './debug-session-browser-storage';
import { createReplaySnapshot } from './debug-session-orchestrator';
import {
  createDebugSessionReferenceRedactor,
  redactDebugSessionHeaders,
  redactDebugSessionReferences,
  redactDebugSessionUrl,
  redactDebugSessionUrlEncoded,
} from './debug-session-references';
import { ɵresetWithheldReports } from './debug-session-sensitive';
import { diffWithPoint, ɵreadGuidedResumeState } from './guided-resume';
import {
  createSendContextSession,
  defaultSendContextRedactor,
} from './send-context-session';

/** Every filter withholds these. */
const WITHHELD: readonly (readonly [name: string, why: string])[] = [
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
  ['authTokens', 'authentication tokens'],
  ['accessTokens', 'authentication tokens'],
  ['refreshTokens', 'authentication tokens'],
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

/**
 * The transfer sends these. A recording filter may still withhold one, because
 * it did before the classifier was shared; the letters say which:
 *
 * w: recording words, anywhere in the key (events, states, the agent view)
 * a: also the agent view's `credential`, for keys inside a value
 * b: HTTP and form bodies (`…Token`, `…Secret`)
 * h: HTTP headers (`token`, `secret`, `api-key` anywhere)
 * s: browser storage and cookies (`auth`, `session`, `token`, `csrf`)
 * u: start URL of a recording (`key` anywhere)
 * f: form fields, p: page actor
 */
const SENT: readonly (readonly [name: string, why: string, held: string])[] = [
  ['sessionId', 'opaque identifier, used in routes and recordings', 's'],
  ['sessionIds', 'opaque identifiers', 's'],
  [
    'userSession',
    'domain object; its token fields are filtered one by one',
    's',
  ],
  ['currentSession', 'domain object: recording, course, game…', 's'],
  ['sessions', 'a list of sessions', 's'],
  ['sessionKey', 'usually the key of a storage entry', 'su'],
  ['tokens', 'design tokens, lexer tokens, LLM usage', 'wahsufp'],
  ['designTokens', 'design system', 'wahsufp'],
  ['maxTokens', 'LLM setting', 'wahsufp'],
  ['colorToken', 'design system', 'wabhsufp'],
  ['designTokenValue', 'design system', 'wahsufp'],
  ['nextPageToken', 'pagination cursor the browser sends back', 'wabhsufp'],
  ['continuationToken', 'pagination cursor', 'wabhsufp'],
  ['cancellationToken', 'cancellation handle', 'wabhsufp'],
  ['tokenId', 'identifier of a token', 'wahsufp'],
  ['tokenExpiresAt', 'date', 'wahsufp'],
  ['tokenCount', 'number of tokens', 'wahsufp'],
  ['passwordPolicy', 'rules shown to the user', 'wasufp'],
  ['passwordStrength', 'score', 'wasufp'],
  ['secretQuestion', 'the question is shown to the user', 'wahsufp'],
  ['cookieConsent', 'consent choice', 'wasuf'],
  ['cookies', 'often consent categories: too ambiguous', 'wasuf'],
  ['credentialId', 'identifier of a credential', 'a'],
  ['boardingPass', 'a document', ''],
  ['passKey', 'WebAuthn: the server side holds no secret', 'u'],
  ['passengers', 'unrelated word', ''],
  ['publicKey', 'public by definition', 'u'],
  ['accessKey', 'keyboard shortcut attribute', 'u'],
  ['idempotencyKey', 'request identifier', 'u'],
  ['paymentAuthorization', 'business record', 'wasuf'],
  ['author', 'unrelated word', 's'],
  // Known misses, of every filter.
  ['userPass', 'ambiguous with boardingPass', ''],
  ['accesstoken', 'no word boundary to read', 'wahsufp'],
  ['otp', 'not recognised as a key, known on a form field', 'fp'],
  ['pin', 'ambiguous with a map pin', ''],
];

const V = 'hunter2';
const holds = (value: unknown) => !JSON.stringify(value ?? null).includes(V);
const address = (name: string) => `component:App#1 / state:${name}#1`;
const methods = { addresses: () => [] } as never;
const registry = (values: Record<string, unknown>) =>
  ({ capture: () => values, list: () => [] }) as never;

function record() {
  const references = createDebugSessionReferenceRedactor(
    defaultSendContextRedactor,
  );
  const session = createSendContextSession({ redactor: references.redactor });
  references.bind(session);
  session.startRecord();
  return session;
}

const storage = (part: object) =>
  redactBrowserStorageSnapshotForArchive(
    {
      version: 1,
      localStorage: [],
      sessionStorage: [],
      cookies: [],
      cookieStoreSupported: true,
      indexedDbSupported: true,
      indexedDb: [],
      warnings: [],
      ...part,
    } as never,
    {},
  ).snapshot;

function field(name: string): HTMLInputElement {
  document.body.innerHTML = '<input>';
  const input = document.querySelector('input') as HTMLInputElement;
  input.setAttribute('name', name);
  return input;
}

async function fetched(name: string) {
  const original = window.fetch;
  window.fetch = (async () =>
    new Response(JSON.stringify({ [name]: V }), {
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;
  const session = record();
  const stop = connectDebugSessionFetchCapture(session);
  await window.fetch('http://x.test/a', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ [name]: V }),
  });
  stop();
  window.fetch = original;
  const [request, response] = session.events;
  assert(request && response);
  return {
    request: (request.payload as { body: string }).body,
    response: (response.response as { body: string }).body,
  };
}

/** `true`: the value is withheld. `letter`: what `SENT` says of the filter. */
const FILTERS: readonly Readonly<{
  filter: string;
  letter: string;
  withholds: (name: string) => boolean | Promise<boolean>;
}>[] = [
  {
    filter: 'agent app/state, primitive name',
    letter: 'w',
    withholds: (name) =>
      holds(
        ɵreadGuidedResumeState(
          { registry: registry({ [address(name)]: V }), methods },
          {},
        ),
      ),
  },
  {
    filter: 'agent app/state, key inside a value',
    letter: 'a',
    withholds: (name) =>
      holds(
        ɵreadGuidedResumeState(
          { registry: registry({ [address('user')]: { [name]: V } }), methods },
          {},
        ),
      ),
  },
  {
    filter: 'agent app/diff, recorded value',
    letter: 'w',
    withholds: (name) =>
      holds(
        diffWithPoint(
          {
            route: '/',
            primitives: { [address(name)]: V },
            warnings: [],
          } as never,
          { registry: registry({}) },
        ),
      ),
  },
  {
    filter: 'recorded event, object key',
    letter: 'w',
    withholds: (name) => {
      const session = record();
      session.capture('custom', 'emitted', { payload: { [name]: V } });
      return holds(session.events);
    },
  },
  {
    filter: 'recorded state, primitive name',
    letter: 'w',
    withholds: (name) => {
      const session = record();
      session.capture('primitive', 'emitted', {
        state: { [address(name)]: V },
      });
      return holds(session.events);
    },
  },
  {
    filter: 'replay checkpoint, primitive name',
    letter: '-',
    withholds: (name) =>
      holds(
        createReplaySnapshot({
          appVersion: '1',
          routeUrl: '/',
          primitives: { [address(name)]: V },
          storage: [],
          inFlightOperations: 0,
        }),
      ),
  },
  {
    filter: 'HTTP JSON body',
    letter: 'b',
    withholds: (name) =>
      holds(
        redactDebugSessionReferences({ [name]: V }, 'salt', 'request.body')
          .value,
      ),
  },
  {
    filter: 'HTTP form body',
    letter: 'b',
    withholds: (name) =>
      holds(
        redactDebugSessionUrlEncoded(
          new URLSearchParams({ [name]: V }).toString(),
          'salt',
          'request.body',
          'out',
        ).value,
      ),
  },
  {
    filter: 'fetch capture, request body',
    letter: 'b',
    withholds: async (name) => holds((await fetched(name)).request),
  },
  {
    filter: 'fetch capture, response body',
    letter: 'b',
    withholds: async (name) => holds((await fetched(name)).response),
  },
  {
    filter: 'HTTP header',
    letter: 'h',
    withholds: (name) =>
      holds(redactDebugSessionHeaders({ [name]: V }, 'salt', 'out').headers),
  },
  {
    filter: 'HTTP URL parameter',
    letter: '-',
    withholds: (name) =>
      holds(
        redactDebugSessionUrl(
          `http://x.test/a?${encodeURIComponent(name)}=${V}`,
          'salt',
        ).url,
      ),
  },
  {
    filter: 'localStorage key',
    letter: 's',
    withholds: (name) => holds(storage({ localStorage: [[name, V]] })),
  },
  {
    filter: 'cookie name',
    letter: 's',
    withholds: (name) => holds(storage({ cookies: [{ name, value: V }] })),
  },
  {
    filter: 'start URL of a recording',
    letter: 'u',
    withholds: (name) => {
      history.replaceState(null, '', `/p?${encodeURIComponent(name)}=${V}`);
      const exported = createSendContextSession().exportSessionJson();
      history.replaceState(null, '', '/');
      return !exported.includes(V);
    },
  },
  {
    filter: 'form field',
    letter: 'f',
    withholds: (name) => {
      const input = field(name);
      const session = record();
      const stop = connectDebugSessionFormCapture(session, {
        captureInputValues: true,
      });
      input.value = V;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      stop();
      return holds(session.events);
    },
  },
  {
    filter: 'page actor control',
    letter: 'p',
    withholds: (name) => isSensitiveControl(field(name)),
  },
];

describe('what recordings and the agent are given, by name', () => {
  beforeEach(() => {
    ɵresetWithheldReports();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('judges the same names as the SSR transfer', () => {
    const transfer = readFileSync(
      resolve(
        process.cwd(),
        'libs/core/src/lib/craft-transfer-snapshot.spec.ts',
      ),
      'utf8',
    );
    const namesOf = (list: string) => {
      const block = transfer.slice(transfer.indexOf(`const ${list}:`));
      return [
        ...block.slice(0, block.indexOf('\n];')).matchAll(/^\s*\['([^']+)',/gm),
      ].map((match) => match[1]);
    };

    expect(WITHHELD.map(([name]) => name)).toEqual(namesOf('WITHHELD'));
    expect(SENT.map(([name]) => name)).toEqual(namesOf('SENT'));
  });

  it.each(FILTERS)('$filter', async ({ letter, withholds }) => {
    const wrong: string[] = [];
    for (const [name] of WITHHELD)
      if (!(await withholds(name))) wrong.push(`${name} travels`);
    for (const [name, , held] of SENT)
      if ((await withholds(name)) !== held.includes(letter))
        wrong.push(`${name} ${held.includes(letter) ? 'travels' : 'withheld'}`);

    expect(wrong).toEqual([]);
  });
});

describe('what a name alone does not tell', () => {
  beforeEach(() => {
    ɵresetWithheldReports();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  // Built at run time: a literal token shape trips secret scanners.
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJl'].join(
    '.',
  );

  it('reads the names inside JSON encoded in a text', () => {
    const session = record();
    session.capture('http', 'started', {
      payload: { body: JSON.stringify({ input: { userPassword: V } }) },
    });
    const untouched = '{ "tokenExpiresAt": "tomorrow" }';

    expect(JSON.stringify(session.events)).not.toContain(V);
    expect(defaultSendContextRedactor({ body: untouched })).toEqual({
      body: untouched,
    });
  });

  it('masks a JSON Web Token by its shape, whatever its name', () => {
    expect(
      JSON.stringify([
        defaultSendContextRedactor({ note: `sent ${jwt} to them` }),
        redactDebugSessionReferences({ value: jwt }, 'salt').value,
        redactDebugSessionUrl(`http://x.test/a?v=${jwt}`, 'salt').url,
      ]),
    ).not.toContain('eyJ');
  });

  it('reads the texts of a captured exception payload as messages', () => {
    const marker = {
      $craftException: 'REFUSED',
      payload: { causes: [{ name: 'Error', message: `password=${V}` }] },
    };
    const session = record();
    session.capture('primitive', 'emitted', {
      name: 'primitive-change',
      state: { a: marker },
    });

    expect(JSON.stringify(session.events)).not.toContain(V);
    expect(JSON.stringify(session.events)).toContain('password=[REDACTED]');
  });

  it('withholds the arguments of a method named after a secret', () => {
    const session = record();
    session.capture('craft', 'started', {
      payload: {
        replayInvocation: {
          address: 'service:auth / state:password#1 / method:set#1',
          args: [V],
        },
      },
    });
    session.capture('custom', 'emitted', {
      name: 'password',
      source: 'source$',
      payload: V,
    });

    expect(JSON.stringify(session.events)).not.toContain(V);
  });

  it('keeps what a host named `session` holds, unlike the transfer', () => {
    const state = { 'service:session / state:cart#1': ['apple'] };

    expect(defaultSendContextRedactor(state)).toEqual(state);
  });

  it('lets a boolean travel to the agent under a sensitive name', () => {
    expect(
      ɵreadGuidedResumeState(
        { registry: registry({ [address('showPassword')]: true }), methods },
        {},
      ),
    ).toMatchObject({
      primitives: { 'component:App / state:showPassword': true },
    });
  });

  it('tells the agent what is withheld and what to do', () => {
    history.replaceState(null, '', '/reset?resetToken=abc');
    const shown = ɵreadGuidedResumeState(
      { registry: registry({ [address('password')]: V }), methods },
      {},
    );
    history.replaceState(null, '', '/');

    expect(shown).toMatchObject({
      route: '/reset?resetToken=%5BREDACTED%5D',
      notice: expect.stringContaining('CRAFT_RECORDING_SENSITIVE_WITHHELD'),
    });
  });

  it('says once, without the value, that a recording is incomplete', () => {
    const session = record();
    session.capture('custom', 'emitted', { payload: { userPassword: V } });
    session.capture('custom', 'emitted', { payload: { userPassword: V } });

    expect(vi.mocked(console.warn).mock.calls).toEqual([
      [expect.stringContaining('CRAFT_RECORDING_SENSITIVE_WITHHELD')],
    ]);
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).not.toContain(V);
  });

  // The limits, pinned so that no documentation promises more than the code.
  // The protection is not to record the value.
  it('does not find a secret under another name or in free text', () => {
    const session = record();
    session.capture('craft', 'started', {
      payload: {
        note: `the password is ${V}`,
        value: V,
        // Positional arguments of a method not named after a secret.
        replayInvocation: {
          address: 'service:auth / method:signIn#1',
          args: ['ada', V],
        },
      },
    });

    expect(JSON.stringify(session.events).split(V)).toHaveLength(4);
  });
});
