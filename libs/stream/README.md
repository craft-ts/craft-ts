# @craft-ts/stream

Typed, Craft-native streams. Every operator accumulates the services a stream
depends on and the exceptions it can raise in the stream's type, so a pipeline
that needs an unprovided service, or that leaves an exception unhandled, fails
to compile.

```bash
npm install @craft-ts/core @craft-ts/stream
```

What it provides:

- `createCraftStream` and the sources (`fromEvent`, `interval`, `timer`,
  `defer`, `bindCallback`, …);
- the operators, chained with a typed `pipe`;
- stream tracing (`provideStreamTrace`, `traceStreamRoot`), recorded by the
  Craft debug tools.

It does not depend on RxJS or on Effect. Adapters to Effect's `Stream`,
`Queue` and `PubSub` live in `@craft-ts/stream-effect`.

Documentation: [Streams](https://craft-ts.github.io/craft/guide/reactivity/streams).

## License

MIT
