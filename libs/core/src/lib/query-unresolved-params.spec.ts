import { describe, it } from 'vitest';
import { craftService } from './craft-service';
import { query } from './query';

const source = { known: 1 };

// An expression TypeScript already reports must stay the only report: the type
// of a primitive that yields it must not give up with TS2589 on top of it.
describe('params that read a member that does not exist', () => {
  it('reports that member only', () => {
    const declare = () =>
      craftService({ name: 'quote', providedIn: 'global' }, function* () {
        yield* query('quote', {
          params: function* () {
            // @ts-expect-error `missing` is not a member of `source`
            return yield* source.missing();
          },
          loader: function* ({ params }) {
            return params;
          },
        });
      });
    void declare;
  });
});
