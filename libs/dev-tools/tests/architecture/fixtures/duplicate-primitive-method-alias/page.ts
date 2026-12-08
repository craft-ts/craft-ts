import {
  button,
  craftComponent,
  craftMethod,
  div,
  state,
} from '../craft-runtime';

export const Page = craftComponent('Page', function* () {
  const counter = yield* state('counter', 0, function* ({ update }) {
    yield* craftMethod('increment', () => update((value) => value + 1));
  });
  const myPrimitiveMethod = counter.increment;
  return div([
    button({ click: myPrimitiveMethod }),
    button({ click: myPrimitiveMethod }),
  ]);
});
