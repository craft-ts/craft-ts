import { computed } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { source$ } from './source$';

describe('source$', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });
  it('should generate a source that enable to emit a value, and the listener to receive it', () => {
    CraftTestBed.runInCraftContext(() => {
      const mySource = source$<string, 'mySource'>('mySource');

      //expectTypeOf(mySource).toEqualTypeOf<Source<string>>();

      let result: undefined | string = undefined;
      mySource.subscribe((v) => (result = v));

      expect(result).toBe(undefined);

      mySource.emit('Hello World');

      expect(result).toBe('Hello World');

      mySource.emit('Hello CraftTS');
      expect(result).toBe('Hello CraftTS');
    });
  });

  it('A listener at n+1 should not get the value when listened and get data for the first time', () => {
    CraftTestBed.runInCraftContext(() => {
      const mySource = source$<string, 'mySource'>('mySource');

      mySource.emit('Hello World');

      let result: undefined | string = undefined;
      mySource.subscribe((v) => (result = v));

      mySource.emit('Hello CraftTS v2');
      expect(result).toBe('Hello CraftTS v2');
    });
  });

  describe('replay', () => {
    it('replays the last n values to a late subscriber, oldest first', () => {
      CraftTestBed.runInCraftContext(() => {
        const mySource = source$<number, 'mySource'>('mySource', { replay: 2 });
        mySource.emit(1);
        mySource.emit(2);
        mySource.emit(3);

        const values: number[] = [];
        mySource.subscribe((v) => values.push(v));
        mySource.emit(4);

        expect(values).toEqual([2, 3, 4]);
      });
    });

    it('replays through asReadonly and does not replay without the option', () => {
      CraftTestBed.runInCraftContext(() => {
        const replayed = source$<number, 'replayed'>('replayed', { replay: 1 });
        const plain = source$<number, 'plain'>('plain');
        replayed.emit(1);
        plain.emit(1);

        const a: number[] = [];
        const b: number[] = [];
        replayed.asReadonly().subscribe((v) => a.push(v));
        plain.asReadonly().subscribe((v) => b.push(v));

        expect(a).toEqual([1]);
        expect(b).toEqual([]);
      });
    });
  });

  describe('initial', () => {
    it('holds the initial value and replays it to the first subscriber', () => {
      CraftTestBed.runInCraftContext(() => {
        const mySource = source$<number, 'mySource'>('mySource', {
          initial: 10,
        });
        expectTypeOf(mySource.value()).toEqualTypeOf<number>();

        const values: number[] = [];
        mySource.subscribe((v) => values.push(v));
        mySource.emit(11);

        expect(mySource.value()).toBe(11);
        expect(values).toEqual([10, 11]);
      });
    });

    it('replays only the latest value once emissions followed the initial one', () => {
      CraftTestBed.runInCraftContext(() => {
        const mySource = source$<number, 'mySource'>('mySource', {
          initial: 0,
        });
        mySource.emit(1);
        mySource.emit(2);

        const values: number[] = [];
        mySource.subscribe((v) => values.push(v));

        expect(values).toEqual([2]);
      });
    });

    it('keeps value() undefined-typed without an initial value', () => {
      CraftTestBed.runInCraftContext(() => {
        const mySource = source$<number, 'mySource'>('mySource');

        expectTypeOf(mySource.value()).toEqualTypeOf<number | undefined>();
        expect(mySource.value()).toBeUndefined();
      });
    });
  });
});
