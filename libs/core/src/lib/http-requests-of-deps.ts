import type { CraftHttpRequest } from './craft-http-client';
import type { MergeObjectUnion, Simplify } from './craft-service.shared';

export type DepsMap<ComponentDeps> = ComponentDeps extends {
  deps: infer Deps extends object;
}
  ? Deps
  : {};
type PropertiesDepsMap<ComponentDeps> = ComponentDeps extends {
  propertiesDeps: infer PropertiesDeps extends object;
}
  ? PropertiesDeps
  : {};

type AnyTrackedCraftHttpRequest = CraftHttpRequest<
  string,
  string,
  unknown,
  unknown,
  unknown,
  any
>;

type HttpRequestKey<Request> = Request extends {
  method: infer Method extends string;
  url: infer Url extends string;
}
  ? `${Method} ${Url}`
  : never;

type HttpRequestsFromDerivedProperties<Properties> = Properties extends object
  ? {
      [Key in Extract<
        keyof Properties,
        string
      >]: Properties[Key] extends AnyTrackedCraftHttpRequest
        ? Properties[Key]
        : never;
    }[Extract<keyof Properties, string>]
  : never;

type HttpRequestsFromDependencyValue<Value> = Value extends {
  providedIn: unknown;
  dependencies: infer Dependencies extends object;
}
  ?
      | HttpRequestsFromDerivedProperties<
          Value extends {
            derivedPropertiesUsed: infer Used extends object;
          }
            ? Used
            : {}
        >
      | HttpRequestsFromDerivedProperties<
          Value extends {
            derivedPropertiesExposed: infer Exposed extends object;
          }
            ? Exposed
            : {}
        >
      | HttpRequestsFromDepsMap<Dependencies>
  : Value extends { deps: object } | { propertiesDeps: object }
    ? HttpRequestsFromComponentDeps<Value>
    : never;

export type HttpRequestsFromDepsMap<Deps extends object> = {
  [Key in Extract<keyof Deps, string>]: HttpRequestsFromDependencyValue<
    Deps[Key]
  >;
}[Extract<keyof Deps, string>];

type HttpRequestsFromPropertiesDepsMap<PropertiesDeps extends object> = {
  [Key in Extract<
    keyof PropertiesDeps,
    string
  >]: PropertiesDeps[Key] extends object
    ? HttpRequestsFromDepsMap<PropertiesDeps[Key]>
    : never;
}[Extract<keyof PropertiesDeps, string>];

export type HttpRequestsFromComponentDeps<ComponentDeps> =
  | HttpRequestsFromDepsMap<DepsMap<ComponentDeps>>
  | HttpRequestsFromPropertiesDepsMap<PropertiesDepsMap<ComponentDeps>>
  | ChildHttpRequests<ComponentDeps>;

/** The requests a contract already carries for the components it renders. */
type ChildHttpRequests<ComponentDeps> = ComponentDeps extends {
  childHttpDeps: infer Requests;
}
  ? Requests[keyof Requests]
  : never;

export type HttpDepsMapFromRequests<Requests> = [Requests] extends [never]
  ? {}
  : Simplify<
      MergeObjectUnion<
        Requests extends AnyTrackedCraftHttpRequest
          ? {
              [Key in HttpRequestKey<Requests>]: Requests;
            }
          : never
      >
    >;

/**
 * The contract entry holding the HTTP requests of what a template renders: its
 * child components, and the services it reads directly.
 *
 * Only the requests travel to the parent, not the children's whole `deps`. The
 * entry is absent when nothing under the template sends one, so the contract of
 * such a component is unchanged.
 */
export type ChildHttpDepsField<TemplateDependencies extends object> =
  // A template whose dependencies are unknown proves nothing.
  0 extends 1 & TemplateDependencies
    ? {}
    : HttpDepsMapFromRequests<
          | HttpRequestsFromDepsMap<TemplateDependencies>
          | HttpRequestsFromComponentDeps<TemplateDependencies>
        > extends infer Requests
      ? [keyof Requests] extends [never]
        ? {}
        : { childHttpDeps: Requests }
      : {};
