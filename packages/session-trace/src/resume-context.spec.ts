import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  resumePrerequisites,
  resumeRecordedCall,
  resumeStory,
  resumeTarget,
  type ResumeArchive,
} from './resume-context.js';

function fixture(id: string): ResumeArchive {
  return JSON.parse(
    gunzipSync(
      readFileSync(
        new URL(`./__fixtures__/${id}.session.json.gz`, import.meta.url),
      ),
    ).toString('utf8'),
  ) as ResumeArchive;
}

const adminEdit = fixture('admin.edit-product');

describe('resumeStory', () => {
  it('tells the session as interactions, calls and routes', () => {
    const story = resumeStory(adminEdit);
    const labels = story.steps.map((step) => `${step.kind} ${step.label}`);
    expect(labels).toEqual(
      expect.arrayContaining([
        'route /admin',
        'interaction EcommerceLoginPanel:button:quick-sign-in:click',
        'call POST /api/auth/login',
        'call GET /api/admin/overview',
        'interaction EcommerceAdminDashboard:button:stock-up:click',
      ]),
    );
    expect(
      story.steps.find((step) => step.label === 'POST /api/auth/login')?.detail,
    ).toEqual({ status: 200 });
  });

  it('stops before the chosen event and keeps the latest steps under the limit', () => {
    const story = resumeStory(adminEdit, { beforeSequence: 40, limit: 2 });
    expect(story.steps.every((step) => step.sequence < 40)).toBe(true);
    expect(story.steps).toHaveLength(2);
    expect(story.omitted).toBeGreaterThan(0);
  });
});

describe('resumePrerequisites probes', () => {
  it('prefers the recorded read that answered who was signed in', () => {
    const call = (
      sequence: number,
      method: string,
      url: string,
      answer: unknown,
      body?: unknown,
    ) => [
      {
        sequence,
        kind: 'http',
        phase: 'started',
        operationId: `op-${sequence}`,
        payload: {
          method,
          url: `http://localhost:4206${url}`,
          headers: {
            accept: 'application/json',
            authorization: 'craft-ref:aa',
            cookie: 'secret',
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      },
      {
        sequence: sequence + 1,
        kind: 'http',
        phase: 'succeeded',
        operationId: `op-${sequence}`,
        response: { status: 200, body: JSON.stringify(answer) },
      },
    ];
    const archive: ResumeArchive = {
      events: [
        {
          sequence: 1,
          kind: 'primitive',
          name: 'primitive-change',
          payload: { address: 'service:session / state:currentSession#1' },
          state: {
            'service:session / state:currentSession#1': {
              token: '[REDACTED]',
              user: { id: 'ines', role: 'product-manager' },
            },
          },
        },
        ...call(2, 'GET', '/api/auth/me', {
          token: 'craft-ref:aa',
          user: { id: 'ines', role: 'product-manager' },
        }),
        ...call(4, 'GET', '/api/admin/overview', { products: [] }),
        ...call(6, 'POST', '/api/orders', { id: 'o1' }, { lines: [] }),
      ],
    };

    const [probe] = resumePrerequisites(archive).probes;

    expect(probe).toMatchObject({
      from: 'GET /api/auth/me',
      method: 'GET',
      url: '/api/auth/me',
      expect: { status: 200, match: ['"role":"product-manager"'] },
    });
    expect(probe?.headers).toEqual({
      accept: 'application/json',
      authorization:
        'Bearer {{state service:session / state:currentSession token}}',
    });
  });
});

describe('resumeStory polling', () => {
  it('tells a poll once until the next gesture, with how often it repeated', () => {
    let sequence = 0;
    const poll = (status: number) => {
      const operationId = `poll-${++sequence}`;
      return [
        {
          sequence: ++sequence,
          kind: 'http',
          phase: 'started',
          operationId,
          payload: {
            method: 'GET',
            url: '/api/admin/overview',
          },
        },
        {
          sequence: ++sequence,
          kind: 'http',
          phase: 'succeeded',
          operationId,
          response: { status, body: '"{}"' },
        },
      ];
    };
    const archive: ResumeArchive = {
      events: [
        ...poll(200),
        ...poll(200),
        ...poll(200),
        {
          sequence: ++sequence,
          kind: 'dom',
          name: 'Admin:button:edit-product:click',
          payload: {},
        },
        ...poll(200),
        ...poll(500),
      ],
    };

    const story = resumeStory(archive);

    expect(
      story.steps.map((step) => [
        step.kind,
        step.label,
        step.detail?.['repeated'] ?? 1,
        step.detail?.['status'],
      ]),
    ).toEqual([
      ['call', 'GET /api/admin/overview', 3, 200],
      ['interaction', 'Admin:button:edit-product:click', 1, undefined],
      ['call', 'GET /api/admin/overview', 1, 200],
      ['call', 'GET /api/admin/overview', 1, 500],
    ]);
    expect(story.steps[0]?.detail?.['lastSequence']).toBeGreaterThan(
      story.steps[0]!.sequence,
    );
  });
});

describe('resumeStory interactions', () => {
  // Shapes of session c2defd99 (Léo adds croissants, composes « La pause café »).
  const tab = '8ff5a423-ebf5-42a7-86e1-4d481e1be53c';
  const click = (
    sequence: number,
    name: string,
    correlationId: string,
    payload: Record<string, unknown> = {},
  ) => ({
    sequence,
    kind: 'dom',
    phase: 'emitted',
    participantId: tab,
    name,
    correlationId,
    payload: {
      action: 'click',
      interactionName: name,
      selector: 'body main > button',
      ...payload,
    },
  });
  const invoked = (
    sequence: number,
    correlationId: string,
    address: string,
    args: unknown[],
    parentOperationId?: string,
  ) => ({
    sequence,
    kind: 'craft',
    phase: 'started',
    participantId: tab,
    correlationId,
    payload: {
      replayInvocation: {
        address,
        args,
        ...(parentOperationId ? { parentOperationId } : {}),
      },
    },
  });
  const archive: ResumeArchive = {
    events: [
      click(120, 'EcommerceCataloguePage:button:add-product:click', 'add-1'),
      invoked(121, 'add-1', 'service:cart / state:cartLines / method:add', [
        { productId: 'croissant', quantity: 1 },
      ]),
      invoked(
        123,
        'add-1',
        'service:cart / mutation:syncServerCart / method:mutate',
        [[{ productId: 'croissant', quantity: 1 }]],
        'craft-call-38',
      ),
      click(259, 'EcommerceCataloguePage:button:increase:click', 'shift-1'),
      invoked(260, 'shift-1', 'service:cart / state:cartLines / method:shift', [
        'croissant|[]',
        1,
      ]),
      click(369, 'EcommerceCataloguePage:button:add-product:click', 'add-2'),
      {
        sequence: 370,
        kind: 'navigation',
        name: 'NavigationStart',
        phase: 'started',
        participantId: tab,
        correlationId: 'add-2',
        payload: { url: '/formule/pause-cafe' },
      },
      {
        sequence: 393,
        kind: 'route-activation',
        name: 'formule/:productId',
        phase: 'succeeded',
        participantId: tab,
        payload: {
          url: '/formule/pause-cafe',
          routePath: 'formule/:productId',
        },
      },
      click(
        440,
        'EcommerceFormulaComposer:button:formula-choice:click',
        'pick-1',
      ),
      invoked(
        441,
        'pick-1',
        'service:shopUi / state:formulaPicks / method:toggle',
        [
          'pause-cafe',
          { id: 'pause-pastry', categoryId: 'pastries', min: 1, max: 2 },
          'cookie',
        ],
      ),
      click(500, 'EcommerceLoginPanel:button:quick-sign-in:click', 'login-1'),
      invoked(
        501,
        'login-1',
        'service:session / mutation:signInProcess / method:mutate',
        [{ email: 'leo@atelier.demo', password: '[REDACTED]' }],
      ),
      // What a recorder that knows the row adds: its track key, index and name.
      click(600, 'EcommerceCartPage:button:remove:click', 'remove-1', {
        target: {
          track: 'pause-cafe',
          index: 1,
          name: 'Retirer La pause café',
        },
      }),
      invoked(
        601,
        'remove-1',
        'service:cart / state:cartLines / method:remove',
        ['craft-ref:ab1ca647f45162ae'],
      ),
    ],
  };

  it('names the item a click acted on', () => {
    const story = resumeStory(archive);
    const interactions = story.steps.filter(
      (step) => step.kind === 'interaction',
    );
    expect(interactions.map((step) => step.label)).toEqual([
      'EcommerceCataloguePage:button:add-product[croissant]:click',
      'EcommerceCataloguePage:button:increase[croissant|[]]:click',
      'EcommerceCataloguePage:button:add-product[pause-cafe]:click',
      'EcommerceFormulaComposer:button:formula-choice[pause-cafe,pause-pastry,cookie]:click',
      'EcommerceLoginPanel:button:quick-sign-in:click',
      'EcommerceCartPage:button:remove[pause-cafe]:click',
    ]);
    expect(interactions[0]?.detail).toEqual({
      act: { id: 'add-product' },
      interaction: 'EcommerceCataloguePage:button:add-product:click',
      subject: ['croissant'],
      via: 'service:cart / state:cartLines / method:add',
    });
    expect(interactions[2]?.detail).toEqual({
      act: { id: 'add-product' },
      interaction: 'EcommerceCataloguePage:button:add-product:click',
      subject: ['pause-cafe'],
      navigatesTo: '/formule/pause-cafe',
    });
    // A named control without a subject still says how to act on it again.
    expect(interactions[4]?.detail).toEqual({ act: { id: 'quick-sign-in' } });
    expect(interactions[5]?.detail).toEqual({
      // The track selects the row; the row index is not an instance index.
      act: { id: 'remove', match: { track: 'pause-cafe' } },
      interaction: 'EcommerceCartPage:button:remove:click',
      subject: ['pause-cafe'],
      row: { track: 'pause-cafe', index: 1 },
      name: 'Retirer La pause café',
      via: 'service:cart / state:cartLines / method:remove',
    });
  });

  it('repeats a typed value or a key, never a masked value, and turns no other event into a click', () => {
    const gesture = (
      sequence: number,
      name: string,
      payload: Record<string, unknown>,
    ) => ({
      ...click(sequence, name, `g-${sequence}`),
      payload: { interactionName: name, ...payload },
    });
    const story = resumeStory({
      events: [
        gesture(1, 'SearchBox:textbox:query:input', {
          action: 'input',
          value: 'croissant',
        }),
        gesture(2, 'SearchBox:textbox:query:keydown', {
          action: 'keydown',
          key: 'Enter',
        }),
        gesture(3, 'SignIn:textbox:password:input', {
          action: 'input',
          value: '[REDACTED]',
        }),
        gesture(4, 'SearchBox:textbox:query:focus', { action: 'focus' }),
      ],
    });
    expect(story.steps.map((step) => step.detail?.['act'])).toEqual([
      { id: 'query', fill: 'croissant' },
      { id: 'query', press: 'Enter' },
      undefined,
      undefined,
    ]);
  });

  it('keeps the story when a recorded route has a malformed escape', () => {
    const story = resumeStory({
      events: [
        click(1, 'Catalogue:link:product:click', 'open-1'),
        {
          sequence: 2,
          kind: 'navigation',
          name: 'NavigationStart',
          phase: 'started',
          participantId: tab,
          correlationId: 'open-1',
          payload: { url: '/produit/100%' },
        },
        {
          sequence: 3,
          kind: 'route-activation',
          name: 'produit/:id',
          phase: 'succeeded',
          participantId: tab,
          payload: { url: '/produit/100%', routePath: 'produit/:id' },
        },
      ],
    });
    expect(story.steps.find((step) => step.kind === 'interaction')?.label).toBe(
      'Catalogue:link:product[100%]:click',
    );
  });

  it('marks invocations that another one caused', () => {
    const story = resumeStory(archive);
    const invocations = story.steps.filter(
      (step) => step.kind === 'invocation',
    );
    expect(invocations.slice(0, 2).map((step) => step.detail)).toEqual([
      { args: [{ productId: 'croissant', quantity: 1 }] },
      { args: [[{ productId: 'croissant', quantity: 1 }]], nested: true },
    ]);
  });
});

describe('resumePrerequisites', () => {
  it('finds who was signed in from the recorded answers and the state', () => {
    const prerequisites = resumePrerequisites(adminEdit);
    expect(prerequisites.identities[0]).toMatchObject({
      role: 'admin',
      id: 'camille',
    });
    expect(prerequisites.session.open).toBe(true);
    // The recorded token is masked: the AI waits for a real one after handing off.
    expect(prerequisites.session.signedInWhen).toMatchObject({
      path: 'token',
      unmasked: true,
    });
    expect(prerequisites.session.signedInWhen?.address).toMatch(/session/);
    const kinds = prerequisites.entities.map(
      (entity) => `${entity.kind}:${entity.id}`,
    );
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(prerequisites.writes.map((write) => write.call)).toContain(
      'POST /api/auth/login',
    );
    // A ready probe: a recorded read the token opened, sent with the live token.
    expect(prerequisites.probes).toEqual([
      expect.objectContaining({
        method: 'GET',
        url: '/api/admin/overview',
        from: 'GET /api/admin/overview',
        headers: {
          authorization: `Bearer {{state ${prerequisites.session.signedInWhen?.address} token}}`,
        },
        expect: { status: 200 },
      }),
    ]);
  });

  it('sees a session closed by a sign-out and reads route parameters', () => {
    const archive: ResumeArchive = {
      events: [
        {
          sequence: 1,
          kind: 'primitive',
          name: 'primitive-change',
          payload: { address: 'service:session / state:currentSession#1' },
          state: {
            'service:session / state:currentSession#1': {
              token: 'craft-ref:aabbccddeeff0011',
              user: { id: 'leo', role: 'client' },
            },
          },
        },
        {
          sequence: 2,
          kind: 'http',
          phase: 'started',
          operationId: 'op',
          payload: {
            method: 'POST',
            url: '/api/auth/logout',
          },
        },
        {
          sequence: 3,
          kind: 'http',
          phase: 'succeeded',
          operationId: 'op',
          response: { status: 200, body: '"ok"' },
        },
        {
          sequence: 4,
          kind: 'route-activation',
          phase: 'succeeded',
          name: 'produit/:productId',
        },
        {
          sequence: 5,
          kind: 'navigation',
          phase: 'started',
          payload: { url: 'http://localhost/produit/flat-white' },
        },
      ],
    };
    const prerequisites = resumePrerequisites(archive);
    expect(prerequisites.session).toMatchObject({ open: false });
    expect(prerequisites.identities[0]).toMatchObject({
      role: 'client',
      id: 'leo',
    });
    expect(prerequisites.entities).toContainEqual({
      kind: 'productId',
      id: 'flat-white',
      source: 'route',
    });
  });
});

describe('resumeTarget and resumeRecordedCall', () => {
  it('rebuilds the state at the point and returns a recorded call', () => {
    const target = resumeTarget(adminEdit);
    expect(target.route).toBe('/admin');
    expect(
      Object.keys(target.primitives).some((address) =>
        address.includes('currentSession'),
      ),
    ).toBe(true);
    const login = resumeRecordedCall(adminEdit, {
      call: 'POST /api/auth/login',
    });
    expect(login).toMatchObject({
      request: {
        method: 'POST',
        url: expect.stringContaining('/api/auth/login'),
      },
      response: { status: 200 },
    });
  });
});

describe('a call of a CraftHttpClient', () => {
  // As `provideCraftHttpTrace` records it: the request context, and the
  // decoded value the client handed the app (no status, no body wrapper).
  const call = (sequence: number, request: object, response: unknown) => [
    {
      sequence,
      kind: 'http',
      phase: 'started',
      operationId: `op-${sequence}`,
      name: 'POST',
      payload: { ...request, source: 'craft-http-client' },
    },
    {
      sequence: sequence + 1,
      kind: 'http',
      phase: 'succeeded',
      operationId: `op-${sequence}`,
      name: 'POST',
      response,
    },
  ];
  const archive: ResumeArchive = {
    events: call(
      2,
      {
        method: 'POST',
        url: '/api/orders',
        payload: { lines: [{ productId: 'croissant', quantity: 2 }] },
      },
      { id: 'order-1', total: 4.8 },
    ),
  };

  it('is recorded with its request payload and the value it answered', () => {
    expect(resumeRecordedCall(archive, { call: 'POST /api/orders' })).toEqual({
      sequence: 2,
      call: 'POST /api/orders',
      request: {
        method: 'POST',
        url: '/api/orders',
        body: { lines: [{ productId: 'croissant', quantity: 2 }] },
      },
      response: { body: { id: 'order-1', total: 4.8 } },
    });
  });
});
