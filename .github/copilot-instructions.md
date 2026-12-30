# Copilot Instructions

- Craft component dependencies are inferred from the component itself. Use `loadCraftComponent` for lazy routes.
- Write no route DI proof: the call that starts the app (`bootstrapCraft` and its siblings) checks providers and inputs. Pass `routes.toRoutes()` directly, and keep `uncheckedAppConfig` in test files.
