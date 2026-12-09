import {
  createCraftChildInjector,
  CraftInjector,
  EventEmitter,
  runInCraftContext,
} from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { craftService, type GetServiceDependencies } from './craft-service';
import { craftExpose } from './craft-primitive-gen';
import { state } from './state';
import { on$ } from './on$';
import { source$ } from './source$';
import { Subject } from 'rxjs';
import { SourceBranded } from './util/util';

describe('on$', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('should call the callback when the source emits a value', () => {
    CraftTestBed.runInCraftContext(() => {
      const mySource = source$<string, 'mySource'>('mySource');
      const callbackResults: string[] = [];

      on$(mySource, (value) => {
        callbackResults.push(value);
        return value;
      });

      expect(callbackResults).toEqual([]);

      mySource.emit('Hello World');
      expect(callbackResults).toEqual(['Hello World']);

      mySource.emit('Hello CraftTS');
      expect(callbackResults).toEqual(['Hello World', 'Hello CraftTS']);
    });
  });

  it('tracks a service yielded only by a source listener inside a state insertion', () => {
    const { ListenerDependency } = craftService(
      { name: 'ListenerDependency', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('value', 1);
      },
    );
    const { ListenerHost } = craftService(
      { name: 'ListenerHost', providedIn: 'function' },
      function* () {
        const source = yield* source$<number, 'listen$'>('listen$');
        yield* state('count', 0, function* ({ set }) {
          yield* on$(source, function* (value) {
            const dependency = yield* ListenerDependency();
            yield* set(value + dependency.value);
          });
        });
      },
    );

    type Deps = GetServiceDependencies<typeof ListenerHost>['dependencies'];
    expectTypeOf<
      Deps['ListenerDependency']['providedIn']
    >().toEqualTypeOf<'toProvide'>();
  });

  it('should return a branded source', () => {
    CraftTestBed.runInCraftContext(() => {
      const mySource = source$<number, 'mySource'>('mySource');

      const brandedSource = on$(mySource, (value) => value * 2);

      // Le readonly source ne devrait pas avoir de méthode emit
      expect(brandedSource).not.toHaveProperty('emit');

      expectTypeOf(brandedSource).toMatchTypeOf<SourceBranded>();
    });
  });

  it('should unsubscribe when the injection context is destroyed', () => {
    const callbackResults: string[] = [];
    let mySource: ReturnType<typeof source$<string, 'mySource'>>;

    // Was an @Component destroyed through a CraftTestBed fixture. What the test is
    // actually about is the injection context's lifetime, so own one directly.
    const injector = createCraftChildInjector(
      [],
      CraftTestBed.inject(CraftInjector),
    );
    runInCraftContext(injector, () => {
      mySource = source$<string, 'mySource'>('mySource');
      on$(mySource, (value) => {
        callbackResults.push(value);
        return value;
      });
    });

    mySource!.emit('before destroy');
    expect(callbackResults).toEqual(['before destroy']);

    injector.destroy();

    mySource!.emit('after destroy');
    // Le callback ne devrait plus être appelé après destruction
    expect(callbackResults).toEqual(['before destroy']);
  });

  it('should work with complex objects', () => {
    CraftTestBed.runInCraftContext(() => {
      interface User {
        id: number;
        name: string;
      }

      const userSource = source$<User, 'userSource'>('userSource');
      const receivedUsers: User[] = [];

      on$(userSource, (user) => {
        receivedUsers.push(user);
        return user;
      });

      userSource.emit({ id: 1, name: 'Alice' });
      userSource.emit({ id: 2, name: 'Bob' });

      expect(receivedUsers).toEqual([
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ]);
    });
  });

  it('should allow the callback to perform side effects', () => {
    CraftTestBed.runInCraftContext(() => {
      const mySource = source$<number, 'mySource'>('mySource');
      let total = 0;

      on$(mySource, (value) => {
        total += value;
        return total;
      });

      mySource.emit(10);
      expect(total).toBe(10);

      mySource.emit(5);
      expect(total).toBe(15);

      mySource.emit(25);
      expect(total).toBe(40);
    });
  });

  it('should allow to pass an EventEmitter as source', () => {
    CraftTestBed.runInCraftContext(() => {
      const mySourceEventEmitter = new EventEmitter<number>();

      const callbackResults: number[] = [];
      mySourceEventEmitter.subscribe((v) => v);
      on$(mySourceEventEmitter, (value) => {
        callbackResults.push(value);
        return value;
      });

      mySourceEventEmitter.emit(1);
      mySourceEventEmitter.emit(2);
      mySourceEventEmitter.emit(3);

      expect(callbackResults).toEqual([1, 2, 3]);
    });
  });
  it('should allow to pass an Observable as source', () => {
    CraftTestBed.runInCraftContext(() => {
      const mySourceEventEmitter = new Subject<number>();

      const callbackResults: number[] = [];
      mySourceEventEmitter.subscribe((v) => v);
      on$(mySourceEventEmitter, (value) => {
        callbackResults.push(value);
        return value;
      });

      mySourceEventEmitter.next(1);
      mySourceEventEmitter.next(2);
      mySourceEventEmitter.next(3);

      expect(callbackResults).toEqual([1, 2, 3]);
    });
  });
});
