# @craft-ts/effect

Speak [Effect](https://effect.website) v4 natively from CraftTS: Effect Layers
become providers, Effect services become Craft services, and an Effect's typed
errors become Craft exceptions that the compiler tracks.

```bash
npm install @craft-ts/core @craft-ts/effect effect
```

`effect` is a peer dependency of this package only. An application that does
not install `@craft-ts/effect` (or another `*-effect` adapter) does not need
Effect at all.

What it provides:

- `runEffect`, `runYieldedEffect` and `syncEffect` — run an Effect where a
  Craft primitive expects a value, with its failures typed;
- `provideLayer` and `effectService` — expose Layers and Effect services
  through Craft's typed dependency injection;
- `assertNoRequirements` and the checked-DI types — a missing Effect service is
  a compile error, not a runtime failure.

Documentation: [Effect integration](https://craft-ts.github.io/craft/guide/advanced/effect).

## License

MIT
