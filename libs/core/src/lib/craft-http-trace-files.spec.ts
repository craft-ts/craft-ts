// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  executeCraftHttpTrace,
  ɵinstallCraftHttpReplay,
  ɵinstallCraftHttpResumeBarrier,
  ɵadvanceCraftHttpReplay,
  ɵdescribeCraftHttpResponse,
  provideCraftHttpTrace,
  type CraftHttpTraceContext,
} from './craft-http-trace';
import { CraftInjector } from './host/craft-compat';
import { ɵsetCraftReplayMode } from './craft-replay';
import { ɵserverFunctionFile } from './server-function-files';

const photo = () =>
  new File(['secret-content'], 'jean-dupont.png', { type: 'image/png' });

/** What a recorder would store: the context, as JSON. */
async function traced(payload: unknown): Promise<string> {
  const seen: CraftHttpTraceContext[] = [];
  const injector = CraftInjector.create({
    providers: [
      provideCraftHttpTrace((context, next) => {
        seen.push(context);
        return next();
      }),
    ],
  });
  const next = vi.fn(async () => 'sent');
  await executeCraftHttpTrace(
    injector,
    { method: 'POST', url: '/upload', payload },
    next,
  );
  return JSON.stringify(seen[0]?.payload, (_key, value) => value);
}

describe('files in HTTP traces (P7)', () => {
  it('keeps the size and declared type of a file, and masks its name', async () => {
    expect(JSON.parse(await traced({ animal: 'cat', photo: photo() }))).toEqual(
      {
        animal: 'cat',
        photo: {
          craftFile: true,
          declaredName: '[REDACTED]',
          declaredType: 'image/png',
          size: 14,
        },
      },
    );
  });

  it('records no byte of a binary payload', async () => {
    const bytes = new TextEncoder().encode('secret-content');
    for (const payload of [bytes, bytes.buffer, [new Blob(['secret'])]]) {
      const stored = await traced(payload);
      expect(stored).not.toContain('secret');
      expect(stored).not.toContain('115'); // the code of "s"
      expect(stored).toMatch(/"size":(14|6)/);
    }
  });

  it('records no value of a form', async () => {
    const form = new FormData();
    form.append('comment', 'secret-comment');
    form.append('photo', photo());
    const stored = await traced(form);
    expect(stored).not.toContain('secret');
    expect(stored).not.toContain('jean-dupont');
    expect(stored).toContain('"comment"');
    expect(stored).toContain('image/png');
  });

  it('records no value of URL search parameters', async () => {
    const stored = await traced(new URLSearchParams({ password: 'secret' }));
    expect(stored).not.toContain('secret');
    expect(stored).toContain('"password"');
  });

  it('leaves a payload without files as it is', async () => {
    const payload = { nested: [{ id: 1 }], at: new Date(0) };
    let received: unknown;
    const restore = ɵinstallCraftHttpResumeBarrier({
      decide: (context) => {
        received = context.payload;
        return { kind: 'live' };
      },
    });
    try {
      await executeCraftHttpTrace(
        CraftInjector.create({ providers: [] }),
        { method: 'POST', url: '/x', payload },
        async () => 'ok',
      );
    } finally {
      restore();
    }
    expect(received).toBe(payload);
  });

  it('does not hand files to the resume barrier', async () => {
    let received = '';
    const restore = ɵinstallCraftHttpResumeBarrier({
      decide: (context) => {
        received = JSON.stringify(context.payload);
        return { kind: 'live' };
      },
    });
    try {
      await executeCraftHttpTrace(
        CraftInjector.create({ providers: [] }),
        { method: 'POST', url: '/x', payload: photo() },
        async () => 'ok',
      );
    } finally {
      restore();
    }
    expect(received).toContain('image/png');
  });

  it('does not replay a result recorded for a different file', async () => {
    const recorded = await traced({ photo: photo() });
    const replay = async (file: File) => {
      ɵsetCraftReplayMode(true);
      const restore = ɵinstallCraftHttpReplay([
        {
          context: {
            method: 'POST',
            url: '/upload',
            payload: JSON.parse(recorded),
          },
          elapsedMs: 0,
          phase: 'succeeded',
          response: 'recorded',
        },
      ]);
      try {
        const result = executeCraftHttpTrace(
          CraftInjector.create({ providers: [] }),
          { method: 'POST', url: '/upload', payload: { photo: file } },
          async () => 'live',
        );
        ɵadvanceCraftHttpReplay(0);
        return await result.catch(() => 'no match');
      } finally {
        restore();
        ɵsetCraftReplayMode(false);
      }
    };

    await expect(replay(photo())).resolves.toBe('recorded');
    await expect(
      replay(new File(['other'], 'a.png', { type: 'image/png' })),
    ).resolves.toBe('no match');
  });
});

describe('a binary response', () => {
  it.each([
    ['blob', new Blob(['secret'], { type: 'image/png' })],
    ['arrayBuffer', new TextEncoder().encode('secret').buffer],
  ] as const)(
    'records a %s as a description and replays one of the same size',
    async (kind, received) => {
      const stored = JSON.parse(
        JSON.stringify(ɵdescribeCraftHttpResponse(received)),
      );
      expect(JSON.stringify(stored)).not.toContain('secret');

      ɵsetCraftReplayMode(true);
      const restore = ɵinstallCraftHttpReplay([
        {
          context: { method: 'GET', url: '/image' },
          elapsedMs: 0,
          phase: 'succeeded',
          response: stored,
        },
      ]);
      try {
        const result = executeCraftHttpTrace(
          CraftInjector.create({ providers: [] }),
          { method: 'GET', url: '/image' },
          async () => received,
        );
        ɵadvanceCraftHttpReplay(0);
        const replayed = await result;
        expect(replayed).not.toBe(received);
        if (kind === 'blob') {
          expect(replayed).toMatchObject({ size: 6, type: 'image/png' });
        } else {
          expect((replayed as ArrayBuffer).byteLength).toBe(6);
        }
      } finally {
        restore();
        ɵsetCraftReplayMode(false);
      }
    },
  );

  it('leaves another response as it is', () => {
    const response = { craftBinaryResponse: 'of the server' };
    expect(ɵdescribeCraftHttpResponse(response)).toBe(response);
  });
});

describe('a received file (P6)', () => {
  it('names what the sender claims as declared', async () => {
    const file = ɵserverFunctionFile(photo());
    expect(file).toMatchObject({
      declaredName: 'jean-dupont.png',
      declaredType: 'image/png',
      size: 14,
    });
    expect(file).not.toHaveProperty('name');
    expect(file).not.toHaveProperty('type');
    expect(new TextDecoder().decode(await file.arrayBuffer())).toBe(
      'secret-content',
    );
    expect(await new Response(file.stream()).text()).toBe('secret-content');
  });
});
