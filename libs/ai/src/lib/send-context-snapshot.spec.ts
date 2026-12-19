import { describe, expect, it } from 'vitest';
import { createSendContextSession } from './send-context-session';
import { relayShownSnapshots } from './send-context-snapshot';

describe('relayShownSnapshots', () => {
  const setup = () => {
    const session = createSendContextSession();
    // The first event opens the clip of the application session: a change.
    session.capture('dom', 'emitted', { name: 'page:main:load' });
    let published = 0;
    const subscription = relayShownSnapshots(session.snapshot$, () => {
      published += 1;
    });
    published = 0;
    return {
      session,
      published: () => published,
      stop: () => {
        subscription.unsubscribe();
        session.destroy();
      },
    };
  };

  it('stays silent for the performance events of the recorder', () => {
    const { session, published, stop } = setup();
    session.capture('performance', 'emitted', { name: 'browser.heartbeat' });
    session.capture('performance', 'emitted', { name: 'browser.longtask' });
    expect(published()).toBe(0);
    stop();
  });

  it('publishes an event of the page, then stays silent for the next measure', () => {
    const { session, published, stop } = setup();
    session.capture('dom', 'emitted', { name: 'page:button:buy:click' });
    expect(published()).toBe(1);
    session.capture('performance', 'emitted', { name: 'browser.longtask' });
    expect(published()).toBe(1);
    stop();
  });

  it('does not publish a clip that only grows with measures, but one that starts, stops or is cleared', () => {
    const { session, published, stop } = setup();
    session.startRecord();
    expect(published()).toBe(1);
    session.capture('performance', 'emitted', { name: 'browser.heartbeat' });
    expect(published()).toBe(1);
    session.capture('dom', 'emitted', { name: 'page:button:buy:click' });
    expect(published()).toBe(2);
    session.stopRecord();
    expect(published()).toBe(3);
    session.clear();
    expect(published()).toBe(4);
    stop();
  });
});
