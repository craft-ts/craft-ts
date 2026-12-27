// Negative witness: this file must NOT compile. `Greeter` is provided by
// nobody, and rendering the page has to say so through the published types.
import {
  craftComponent,
  div,
  p,
  renderCraftComponent,
} from '@craft-ts/component';
import { craftExpose, craftService } from '@craft-ts/core';

const { Greeter } = craftService(
  { name: 'Greeter', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('word', 'hello');
  },
);

const Page = craftComponent('page', function* () {
  const greeter = yield* Greeter();
  return div([p(greeter.word)]);
});

renderCraftComponent(Page, {});
