<!-- Generated file. Run node tools/generate-diagnostics-docs.mjs. -->

# CraftTS diagnostic catalogue

Use `craft-ts diagnostics <CODE>` for one entry; omit CODE to list all.

## CRAFT-DI-001: Craft dependency has no provider

**Cause:** A Craft token was requested from an injector that has no matching provider in its ancestry.

**Solution:** Register a provider for the token at the application, route, or service scope that owns the consumer. Use optional injection only when absence is expected.

**Example:** `providers: [provide(MyService, () => new MyService())]`

## CRAFT-DI-002: Route dependency is not provided

**Cause:** A route declares a service dependency that is not available from its route or parent providers.

**Solution:** Add the service to the route providers or to an ancestor route provider list.

**Example:** `{ path: 'users', providers: [provide(UserService, () => new UserService())] }`

## CRAFT-IN-001: Required service input is missing

**Cause:** A required input was read before its owner supplied a value.

**Solution:** Bind the input at the component boundary or declare it optional only if the service can operate without it.

**Example:** `<user-card [userId]="selectedUserId" />`

## CRAFT-GEN-001: Unsupported yield in Craft generator

**Cause:** The generator yielded a value that is not a supported Craft instruction.

**Solution:** Yield a Craft primitive/instruction, or move ordinary asynchronous work into a supported task primitive.

**Example:** `const data = yield* query(loadData);`
