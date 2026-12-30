// @vitest-environment jsdom
/**
 * A block does not render again when what it mounts writes a state the block
 * has already read: the kernel marks a running effect and leaves it. In
 * development, an `ifNode` or a `matchNode` that ends its run with that mark
 * says so. It only reads the mark: the page does the same with and without it.
 */
import { craftComputed, craftEffect, craftSignal } from '@craft-ts/core';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import {
  craftComponent,
  div,
  forNode,
  ifNode,
  matchNode,
  span,
} from '../index';
import { renderCraftComponent } from './testing';

describe('a block written to while it renders', () => {
  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const reports = () =>
    warn.mock.calls
      .map((call) => String(call[0]))
      .filter((message) => message.startsWith('[craft render]'));

  /** A component whose effect writes `value` into `to` as soon as it mounts. */
  const writerOf = (
    name: string,
    to: { set(value: number): void },
    value: number,
  ) =>
    craftComponent(name, function* () {
      yield* craftEffect('reachedWriter', () => to.set(value));
      return span('open');
    });

  /** An ifNode open from step 2 while `written` is under `limit`. */
  function block(name: string, step: () => number, limit: number) {
    const written = craftSignal(0);
    const Writer = writerOf(`${name}Writer`, written, 1);
    const Block = craftComponent(`${name}Block`, function* () {
      return div([
        ifNode(
          'reached',
          function* () {
            return step() > 1 && written() < limit;
          },
          () => Writer({}),
          () => span('closed'),
        ),
      ]);
    });
    return { Block, written };
  }

  it('says which ifNode had read what its content wrote', async () => {
    const step = craftSignal(1);
    const { Block } = block('ReachedIf', step, 1);
    const view = await renderCraftComponent(Block);
    expect(reports()).toEqual([]);

    step.set(2);

    expect(reports()).toEqual([
      expect.stringMatching(
        /^\[craft render\] component:ReachedIfBlock > ifNode "reached" had read a state that was written while it rendered/,
      ),
    ]);
    // Only said: the block is not rendered again.
    expect(view.element.textContent).toBe('open');
    view.destroy();
  });

  it('says it for a block that is open at the first mount', async () => {
    const { Block } = block('ReachedFirst', () => 2, 1);

    const view = await renderCraftComponent(Block);

    expect(reports()).toHaveLength(1);
    expect(reports()[0]).toContain('component:ReachedFirstBlock');
    view.destroy();
  });

  it('says it once for a block, however often and in however many rows', async () => {
    const step = craftSignal(1);
    const { Block, written } = block('ReachedOnce', step, 1);
    const Page = craftComponent('ReachedOncePage', function* () {
      return div([
        forNode(
          () => ['a', 'b', 'c'],
          { track: (row) => row },
          () => Block({}),
        ),
      ]);
    });
    const view = await renderCraftComponent(Page);

    for (const next of [2, 1, 3]) {
      written.set(0);
      step.set(next);
    }

    expect(reports()).toHaveLength(1);
    view.destroy();
  });

  it('says it for each matchNode of a component, by its cases', async () => {
    const step = craftSignal(1);
    const first = craftSignal(0);
    const second = craftSignal(0);
    const First = writerOf('ReachedMatchFirst', first, 1);
    const Second = writerOf('ReachedMatchSecond', second, 1);
    const Page = craftComponent('ReachedMatchPage', function* () {
      return div([
        matchNode.exhaustive(
          () => (step() > 1 && first() === 0 ? 'open' : 'closed'),
          { open: () => First({}), closed: () => span('closed') },
        ),
        matchNode.exhaustive(
          () => (step() > 2 && second() === 0 ? 'on' : 'off'),
          { on: () => Second({}), off: () => span('off') },
        ),
      ]);
    });
    const view = await renderCraftComponent(Page);

    step.set(2);
    step.set(3);

    expect(reports()).toHaveLength(2);
    expect(reports()[0]).toContain('matchNode(open, closed)');
    expect(reports()[1]).toContain('matchNode(on, off)');
    view.destroy();
  });

  it('cannot tell a write that leaves the condition as it was', async () => {
    const step = craftSignal(1);
    // The content writes what the condition read, and the branch stays right.
    const { Block } = block('ReachedSame', step, 5);
    const view = await renderCraftComponent(Block);

    step.set(2);

    expect(view.element.textContent).toBe('open');
    expect(reports()).toHaveLength(1);
    view.destroy();
  });

  it('says nothing when the content writes what the block has not read', async () => {
    const step = craftSignal(1);
    const elsewhere = craftSignal(0);
    const Writer = writerOf('ReachedElsewhereWriter', elsewhere, 1);
    const Page = craftComponent('ReachedElsewherePage', function* () {
      return div([
        ifNode(
          'elsewhere',
          function* () {
            return step() > 1;
          },
          () => Writer({}),
        ),
      ]);
    });
    const view = await renderCraftComponent(Page);

    step.set(2);

    expect(reports()).toEqual([]);
    view.destroy();
  });

  it('says nothing when the write comes after the mount', async () => {
    const step = craftSignal(1);
    const written = craftSignal(0);
    const Later = craftComponent('ReachedLater', function* () {
      queueMicrotask(() => written.set(1));
      return span('open');
    });
    const Page = craftComponent('ReachedLaterPage', function* () {
      return div([
        ifNode(
          'later',
          function* () {
            return step() > 1 && written() === 0;
          },
          () => Later({}),
          () => span('closed'),
        ),
      ]);
    });
    const view = await renderCraftComponent(Page);

    step.set(2);
    await Promise.resolve();

    expect(view.element.textContent).toBe('closed');
    expect(reports()).toEqual([]);
    view.destroy();
  });

  describe('an ifNode that keeps its branches', () => {
    /** The block of the first test, with `keepAlive`. */
    function keptBlock(name: string, step: () => number) {
      const written = craftSignal(0);
      const Writer = writerOf(`${name}Writer`, written, 1);
      return craftComponent(`${name}Block`, function* () {
        return div([
          ifNode(
            'reached',
            function* () {
              return step() > 1 && written() < 1;
            },
            () => Writer({}),
            () => span('closed'),
            { keepAlive: true },
          ),
        ]);
      });
    }

    it('says it as an ordinary ifNode does', async () => {
      const step = craftSignal(1);
      const view = await renderCraftComponent(keptBlock('ReachedKept', step));
      expect(reports()).toEqual([]);

      step.set(2);

      expect(reports()).toEqual([
        expect.stringMatching(
          /^\[craft render\] component:ReachedKeptBlock > ifNode "reached" had read a state that was written while it rendered/,
        ),
      ]);
      expect(view.element.textContent).toBe('open');
      view.destroy();
    });

    it('says nothing when a branch leaves, is held, and comes back', async () => {
      const step = craftSignal(1);
      const elsewhere = craftSignal(0);
      const Writer = writerOf('ReachedKeptQuietWriter', elsewhere, 1);
      const Page = craftComponent('ReachedKeptQuietPage', function* () {
        return div([
          ifNode(
            'quiet',
            function* () {
              return step() > 1;
            },
            () => Writer({}),
            () => span('closed'),
            { keepAlive: true },
          ),
        ]);
      });
      const view = await renderCraftComponent(Page);
      const shown: string[] = [];

      for (const next of [2, 1, 2, 1]) {
        step.set(next);
        shown.push(view.element.textContent ?? '');
      }

      expect(shown).toEqual(['open', 'closed', 'open', 'closed']);
      expect(reports()).toEqual([]);
      view.destroy();
    });

    it('does in production what it does in development', async () => {
      const run = async (name: string) => {
        const step = craftSignal(1);
        const view = await renderCraftComponent(keptBlock(name, step));
        const shown: string[] = [];
        for (const next of [2, 1, 2]) {
          step.set(next);
          shown.push(view.element.textContent ?? '');
        }
        view.destroy();
        return shown;
      };
      const development = await run('ReachedKeptDev');
      expect(reports()).toHaveLength(1);
      warn.mockClear();
      vi.stubEnv('NODE_ENV', 'production');

      const production = await run('ReachedKeptProd');

      expect(production).toEqual(development);
      expect(reports()).toEqual([]);
    });
  });

  describe('in production', () => {
    /** What a page shows at each step, and how often its condition ran. */
    type Run = { readonly shown: string[]; readonly conditions: number };

    /**
     * A sibling binding reads the state the content wrote: that later read is
     * what wakes the block.
     */
    async function wokenBySibling(name: string): Promise<Run> {
      const closed = craftSignal(false);
      const other = craftSignal(0);
      let conditions = 0;
      const Panel = craftComponent(`${name}SiblingPanel`, function* () {
        yield* craftEffect('closeIt', () => closed.set(true));
        return span('panel');
      });
      const Page = craftComponent(`${name}SiblingPage`, function* () {
        return div([
          ifNode(
            'showPanel',
            function* () {
              conditions += 1;
              return !closed();
            },
            () => Panel({}),
            () => span('closed'),
          ),
          span(() => ` ${closed() ? 'closed' : 'open'}`),
          span(() => ` ${other()}`),
        ]);
      });
      const view = await renderCraftComponent(Page);
      const shown = [view.element.textContent ?? ''];
      other.set(1);
      shown.push(view.element.textContent ?? '');
      view.destroy();
      return { shown, conditions };
    }

    /**
     * The condition reads a computed whose source the content writes twice,
     * then the source changes for good.
     */
    async function behindAComputed(name: string): Promise<Run> {
      const step = craftSignal(1);
      const source = craftSignal(0);
      let conditions = 0;
      const Writer = craftComponent(`${name}ComputedWriter`, function* () {
        yield* craftEffect('writeTwice', () => {
          source.set(1);
          source.set(2);
        });
        return span('open');
      });
      const Page = craftComponent(`${name}ComputedPage`, function* () {
        const small = yield* craftComputed('small', () => source() < 10);
        return div([
          ifNode(
            'show',
            function* () {
              conditions += 1;
              return step() > 1 && (yield* small());
            },
            () => Writer({}),
            () => span('closed'),
          ),
        ]);
      });
      const view = await renderCraftComponent(Page);
      step.set(2);
      const shown = [view.element.textContent ?? ''];
      source.set(50);
      shown.push(view.element.textContent ?? '');
      view.destroy();
      return { shown, conditions };
    }

    it.each([
      ['a block a sibling wakes', wokenBySibling],
      ['a block behind a computed', behindAComputed],
    ])('does for %s what development does', async (_shape, page) => {
      const development = await page('ReachedDev');
      expect(reports()).toHaveLength(1);
      warn.mockClear();
      vi.stubEnv('NODE_ENV', 'production');

      const production = await page('ReachedProd');

      expect(production).toEqual(development);
      expect(reports()).toEqual([]);
    });
  });
});
