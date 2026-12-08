# @craft-ts/style-testing

What a component can look like, enumerated, and what a person has already
agreed to.

```bash
npm install -D @craft-ts/style-testing @playwright/test
```

Two tiers, which do not compete:

- **the matrix** comes from the metadata `@craft-ts/style` sheets already
  carry. An axis a class never crosses contributes nothing, and every point it
  does cross carries the driver that reaches it. Nothing here parses CSS.
- **the digest** is what a render actually produced: boxes, intrinsic sizes, a
  closed list of styles and a handful of discrete facts. It is what a human
  judges, and what makes overflow, truncation, overlap and contrast decidable
  without one.

The review application (`./review`, `./visual-app/*`) serves the queue of
decisions to take. The register that stores those judgements is
`@craft-ts/attest`, which knows nothing about styles.

`craft-ts attest review` runs a CraftTS application, so it also needs
`@craft-ts/core`, `@craft-ts/component` and `@craft-ts/ai`. They are optional
peers; the rest of the package works without them.

```bash
npm install -D @craft-ts/core @craft-ts/component @craft-ts/ai
```

Documentation: [Visual attestation](https://craft-ts.github.io/craft/guide/style/attestation).

## License

MIT
