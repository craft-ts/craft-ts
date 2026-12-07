# @craft-ts/i18n

Type-safe internationalisation for CraftTS. It closes the key set, checks every
locale for parity, types each message parameter by its token, and requires the
plural categories each locale actually needs. It imports no UI framework and no
Effect.

```bash
npm install @craft-ts/core @craft-ts/i18n
```

- `@craft-ts/i18n` — catalogues, tokens and the runtime;
- `@craft-ts/i18n/testing` — catalogue validation, pseudo-locales and edge
  values to test layouts with the longest text each locale produces.

An Effect adapter is available as `@craft-ts/i18n-effect`.

Documentation: [Internationalisation](https://craft-ts.github.io/craft/guide/i18n/).

## License

MIT
