# @craft-ts/stream-effect

Adapters between `@craft-ts/stream` and Effect v4: `Stream`, `Queue`,
`PubSub`, `SubscriptionRef` and `Schedule` in both directions, plus a
temporal clock service shared by both runtimes.

```bash
npm install @craft-ts/core @craft-ts/stream @craft-ts/effect @craft-ts/stream-effect effect
```

What it provides:

- `fromStream`, `fromQueue`, `fromPubSub`, `fromSubscriptionRef` — an
  Effect source read as a Craft stream;
- `toStream` — a Craft stream read as an Effect `Stream`;
- `fromEffectSchedule` and `toEffectSchedule` — schedules in both directions;
- `craftTemporalClock` — one clock for Craft and Effect, controllable in tests.

Documentation: [Streams](https://craft-ts.github.io/craft/guide/reactivity/streams) and
[Effect integration](https://craft-ts.github.io/craft/guide/advanced/effect).

## License

MIT
