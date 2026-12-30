import type { NavEntry, SidebarEntry, SiteConfig } from '@craft-ts/docs-ui';

/**
 * The shape of the site: what the top bar and the sidebars list, and under which
 * prefix. It is the site's own: editing a page's place in the navigation means
 * editing this file, nothing else reads it.
 *
 * A page in no sidebar still renders, but has no entry highlighted and no
 * previous/next (see `KNOWN_ORPHANS` in `site.spec.ts`).
 */

const learnSidebar: readonly SidebarEntry[] = [
  {
    text: 'Learn',
    items: [
      { text: 'Overview', link: '/learn/' },
      { text: '1. Your first state', link: '/learn/01-first-state' },
      { text: '2. Derive instead of duplicate', link: '/learn/02-derive' },
      { text: '3. Move logic out of the component', link: '/learn/03-service' },
      { text: '4. Compose services', link: '/learn/04-compose' },
      { text: '5. Load server data', link: '/learn/05-load-data' },
      { text: '6. Write server data', link: '/learn/06-mutate-data' },
      { text: '7. Put state in the URL', link: '/learn/07-url-state' },
      { text: '8. Build a form', link: '/learn/08-forms' },
      { text: '9. Wire up routing', link: '/learn/09-routing' },
      { text: '10. Test what you wrote', link: '/learn/10-testing' },
      { text: 'Where to go next', link: '/learn/next' },
    ],
  },
];

const guideSidebar: readonly SidebarEntry[] = [
  { text: 'Guide overview', link: '/guide/' },
  { text: 'Create a project', link: '/guide/create-project' },
  {
    text: 'Core concepts',
    collapsed: false,
    items: [
      { text: 'The mental model', link: '/guide/concepts/mental-model' },
      {
        text: 'Which primitive should I use?',
        link: '/guide/concepts/choose-primitive',
      },
      {
        text: 'Anatomy of a primitive',
        link: '/guide/concepts/primitive-anatomy',
      },
      { text: 'Generators and yield*', link: '/guide/concepts/generators' },
      { text: 'Insertions', link: '/guide/concepts/insertions' },
      {
        text: 'Typed insertion pipes',
        link: '/guide/concepts/insertion-pipes',
      },
      { text: 'Exceptions as values', link: '/guide/concepts/exceptions' },
      {
        text: 'Contracts: four questions',
        link: '/guide/concepts/contracts',
      },
    ],
  },
  {
    text: 'Managing state',
    collapsed: false,
    items: [
      { text: 'Local state', link: '/guide/state/local-state' },
      { text: 'State machines', link: '/guide/state/state-machines' },
      { text: 'query', link: '/guide/state/server-state' },
      { text: 'Mutations', link: '/guide/state/mutations' },
      { text: 'queryParams', link: '/guide/state/url-state' },
      { text: 'asyncProcess', link: '/guide/state/async-process' },
      { text: 'Selecting', link: '/guide/state/select' },
      { text: 'Reacting to mutations', link: '/guide/state/react-on-mutation' },
      { text: 'Collections', link: '/guide/state/collections' },
      { text: 'Collection utilities', link: '/guide/state/collections-utils' },
      { text: 'Persistence', link: '/guide/state/persistence' },
      {
        text: 'GlobalPersisterHandler',
        link: '/guide/state/persistence-handler',
      },
      {
        text: 'Pagination placeholders',
        link: '/guide/state/pagination-placeholder',
      },
      { text: 'Schema validation', link: '/guide/state/schema-validation' },
    ],
  },
  {
    text: 'Recommended approaches',
    collapsed: false,
    items: [
      {
        text: 'Inject at the point of use',
        link: '/guide/patterns/inject-at-point-of-use',
      },
    ],
  },
  {
    text: 'Structuring the app',
    collapsed: true,
    items: [
      { text: 'craftService', link: '/guide/app/craft-service' },
      { text: 'Service scopes', link: '/guide/app/service-scopes' },
      { text: 'Shaping the public API', link: '/guide/app/expose-api' },
      { text: 'Abstract services', link: '/guide/app/abstract-services' },
      { text: 'App start', link: '/guide/app/app-start' },
      { text: 'Lazy services', link: '/guide/app/lazy-services' },
      { text: 'Server functions', link: '/guide/app/server-functions' },
      { text: 'File uploads', link: '/guide/app/file-uploads' },
      {
        text: 'Browser values and element directives',
        link: '/guide/app/browser',
      },
      {
        text: 'Forms without JavaScript',
        link: '/guide/app/forms-without-javascript',
      },
      {
        text: 'Content Security Policy',
        link: '/guide/app/content-security-policy',
      },
      { text: 'craftRegisterFor', link: '/guide/app/register' },
      { text: 'Target wrapper', link: '/guide/app/target-wrapper' },
    ],
  },
  {
    text: 'Routing & type-safe DI',
    collapsed: true,
    items: [
      { text: 'Setup', link: '/guide/routing/setup' },
      { text: 'CLI automation', link: '/guide/routing/automation' },
      { text: 'Named navigations', link: '/guide/routing/named-navigations' },
      {
        text: 'Automatic navigations',
        link: '/guide/routing/automatic-navigations',
      },
      { text: 'Route providers', link: '/guide/routing/route-providers' },
      { text: 'Route guards', link: '/guide/routing/guards' },
      {
        text: 'Route exception handling',
        link: '/guide/routing/exception-handling',
      },
      { text: 'Non-blocking navigation', link: '/guide/routing/pending-ui' },
      { text: 'Head per route', link: '/guide/routing/head' },
      {
        text: 'Leaving a page, scroll and search params',
        link: '/guide/routing/navigation-behaviour',
      },
      {
        text: 'Global error component',
        link: '/guide/routing/global-error-component',
      },
      { text: 'Route load errors', link: '/guide/routing/route-load-errors' },
      { text: 'Scaling routes', link: '/guide/routing/scaling' },
    ],
  },
  {
    text: 'Components & templates',
    collapsed: false,
    items: [
      { text: 'Components', link: '/guide/components/' },
      {
        text: 'Generic components',
        link: '/guide/components/generic-components',
      },
      {
        text: 'Typed CSS variables',
        link: '/guide/components/css-variables',
      },
      {
        text: 'Fine-grained reactivity',
        link: '/guide/components/fine-grained-reactivity',
      },
      {
        text: 'Progressive rendering',
        link: '/guide/components/schedule-for',
      },
      {
        text: 'Directives and .pipe(...)',
        link: '/guide/components/directives',
      },
      {
        text: 'settledValue & pendingNode',
        link: '/guide/components/pending-node',
      },
      { text: 'asyncStateNode', link: '/guide/components/async-state-node' },
      { text: 'Accessibility', link: '/guide/components/accessibility' },
      { text: 'Customization', link: '/guide/components/customization' },
      {
        text: 'Content projection',
        link: '/guide/components/content-projection',
      },
      { text: 'Portals', link: '/guide/components/portals' },
      {
        text: 'Composition boundaries',
        link: '/guide/components/composition-boundaries',
      },
      { text: 'Styling a component', link: '/guide/components/styles' },
      {
        text: 'Template migrator',
        link: '/guide/components/template-migrator',
      },
    ],
  },
  {
    text: 'Typed styles',
    collapsed: true,
    items: [
      { text: 'Introduction', link: '/guide/style/' },
      { text: 'Activating the style system', link: '/guide/style/setup' },
      { text: 'Style without CraftTS', link: '/guide/style/without-craft' },
      { text: 'Defining a design system', link: '/guide/style/define' },
      { text: 'Tokens and variables', link: '/guide/style/tokens' },
      { text: 'Global foundation and fonts', link: '/guide/style/foundation' },
      {
        text: 'Pseudo-elements and animations',
        link: '/guide/style/pseudo-elements',
      },
      { text: 'Axes and the matrix', link: '/guide/style/variants' },
      { text: 'Context obligations', link: '/guide/style/obligations' },
      { text: 'Testing visual states', link: '/guide/style/testing' },
      { text: 'Text contrast', link: '/guide/style/contrast' },
      { text: 'Visual attestation', link: '/guide/style/attestation' },
      { text: 'Herbier components (@craft-ts/ui)', link: '/guide/style/ui' },
      {
        text: 'Template obligations',
        link: '/guide/style/template-obligations',
      },
    ],
  },
  {
    text: 'Forms',
    collapsed: true,
    items: [
      { text: 'Overview', link: '/guide/forms/' },
      { text: 'Validators', link: '/guide/forms/validation' },
      { text: 'Submitting', link: '/guide/forms/submit' },
      { text: 'Nested forms', link: '/guide/forms/nested' },
      { text: 'Exception handling', link: '/guide/forms/exceptions' },
      { text: 'Complete examples', link: '/guide/forms/examples' },
    ],
  },
  {
    text: 'Testing',
    collapsed: true,
    items: [
      { text: 'Testing services', link: '/guide/testing/services' },
      { text: 'Testing components', link: '/guide/testing/components' },
      { text: 'Type-level tests', link: '/guide/testing/type-level' },
      { text: 'Browser boundaries', link: '/guide/testing/browser-boundaries' },
      { text: 'Page stability', link: '/guide/testing/page-stability' },
      {
        text: 'Architecture rules',
        collapsed: true,
        items: [
          { text: 'Overview', link: '/guide/testing/architecture' },
          {
            text: 'Declarative baseline',
            link: '/guide/testing/architecture/declarative-baseline',
          },
          {
            text: 'Unique identities',
            link: '/guide/testing/architecture/unique-identities',
          },
          {
            text: 'HTTP endpoint ownership',
            link: '/guide/testing/architecture/http-endpoint-ownership',
          },
          {
            text: 'Computed purity',
            link: '/guide/testing/architecture/computed-purity',
          },
          {
            text: 'Dependency cycles',
            link: '/guide/testing/architecture/dependency-cycles',
          },
          {
            text: 'Mutation reactions',
            link: '/guide/testing/architecture/mutation-reactions',
          },
          {
            text: 'Route DI proofs',
            link: '/guide/testing/architecture/route-di-proofs',
          },
          {
            text: 'Route component files',
            link: '/guide/testing/architecture/route-component-files',
          },
          {
            text: 'Path boundaries',
            link: '/guide/testing/architecture/path-boundaries',
          },
          {
            text: 'Exclusive links',
            link: '/guide/testing/architecture/exclusive-links',
          },
          {
            text: 'Persisted identities',
            link: '/guide/testing/architecture/persisted-identities',
          },
          {
            text: 'Client storage write ownership',
            link: '/guide/testing/architecture/client-storage-write-ownership',
          },
          {
            text: 'insertSelect keys',
            link: '/guide/testing/architecture/insert-select-keys',
          },
          {
            text: 'craftEffect and network',
            link: '/guide/testing/architecture/craft-effect-network',
          },
          {
            text: 'craftEffect and imperative sync',
            link: '/guide/testing/architecture/craft-effect-imperative-sync',
          },
          {
            text: 'Interactive element names',
            link: '/guide/testing/architecture/interactive-element-names',
          },
          {
            text: 'Metric thresholds',
            link: '/guide/testing/architecture/metric-thresholds',
          },
          {
            text: 'Server-state loaders',
            link: '/guide/testing/architecture/server-state-loader',
          },
          {
            text: 'Primitive loader requirements',
            link: '/guide/testing/architecture/primitive-loader-requirements',
          },
          {
            text: 'Query params route ownership',
            link: '/guide/testing/architecture/query-params-route-ownership',
          },
          {
            text: 'Runtime entity names',
            link: '/guide/testing/architecture/runtime-entity-names',
          },
          {
            text: 'Schema-bound state axes',
            link: '/guide/testing/architecture/state-axis-schema-bound',
          },
        ],
      },
      {
        text: 'Extensible architecture graph',
        link: '/guide/testing/extensible-architecture-graph',
      },
      { text: 'Graph insights', link: '/guide/testing/graph-insights' },
      { text: 'Craft graph vs Nx', link: '/guide/testing/craft-graph-vs-nx' },
    ],
  },
  {
    text: 'Tooling',
    collapsed: true,
    items: [{ text: 'Oxlint rules', link: '/guide/routing/oxlint-rules' }],
  },
  {
    text: 'Reactivity utilities',
    collapsed: true,
    items: [
      { text: 'craftComputed', link: '/guide/reactivity/craft-computed' },
      { text: 'craftEffect', link: '/guide/reactivity/craft-effect' },
      { text: 'Lifecycle', link: '/guide/reactivity/lifecycle' },
      { text: 'craftMethod', link: '/guide/reactivity/craft-method' },
      { text: 'source$', link: '/guide/reactivity/source' },
      { text: 'on$', link: '/guide/reactivity/on' },
      {
        text: 'fromEventToSource$',
        link: '/guide/reactivity/from-event-to-source',
      },
      { text: 'sourceFromEvent', link: '/guide/reactivity/source-from-event' },
      { text: 'Typed streams', link: '/guide/reactivity/streams' },
    ],
  },
  {
    text: 'Internationalisation',
    collapsed: true,
    items: [
      { text: 'Type-safe i18n', link: '/guide/i18n/' },
      { text: 'The catalogue', link: '/guide/i18n/catalog' },
      { text: 'Tokens', link: '/guide/i18n/tokens' },
      { text: 'The runtime', link: '/guide/i18n/runtime' },
    ],
  },
  {
    text: 'Deployment (experimental)',
    collapsed: true,
    items: [
      { text: 'Overview', link: '/guide/deployment/' },
      { text: 'Manifest reference', link: '/guide/deployment/manifest' },
      { text: 'Diagnostics', link: '/guide/deployment/diagnostics' },
      { text: 'Providers', link: '/guide/deployment/providers' },
      { text: 'Alchemy provider', link: '/guide/deployment/alchemy' },
    ],
  },
  {
    text: 'Going further',
    collapsed: true,
    items: [
      { text: 'SSR and hydration', link: '/guide/advanced/ssr-hydration' },
      { text: 'Program operators', link: '/guide/advanced/program-operators' },
      { text: 'Pattern matching', link: '/guide/advanced/pattern-matching' },
      { text: 'Observability', link: '/guide/advanced/observability' },
      { text: 'Browser DevTools', link: '/guide/advanced/devtools-extension' },
      { text: 'AI agents', link: '/guide/ai/' },
      { text: 'Temporal runtime', link: '/guide/advanced/temporal-runtime' },
      {
        text: 'Dependency-injection diagnostics',
        link: '/guide/diagnostics/dependency-injection',
      },
    ],
  },
];

const resourcesSidebar: readonly SidebarEntry[] = [
  {
    text: 'Resources',
    items: [
      { text: 'CraftTS Cloud (early access)', link: '/resources/cloud' },
      { text: 'Status and limits', link: '/resources/status' },
      { text: 'Examples', link: '/resources/examples' },
      { text: 'Coding agents', link: '/resources/ai-agents' },
      { text: 'Migration', link: '/resources/migration' },
      {
        text: 'Renames: _tag and providedIn',
        link: '/guide/migration/wave-1-tag-and-provided-in',
      },
      {
        text: 'Insertions expose what they yield',
        link: '/guide/migration/insertions-yield',
      },
      {
        text: '0.21: production mode',
        link: '/guide/migration/production-mode',
      },
      { text: 'Benchmarks', link: '/resources/benchmarks' },
      { text: 'CraftTS and Angular', link: '/resources/angular' },
      { text: 'Press kit', link: '/resources/press-kit' },
      { text: 'Backlog', link: '/resources/backlog' },
    ],
  },
];

const aiAgentsSidebar: readonly SidebarEntry[] = [
  {
    text: 'AI agents',
    items: [
      { text: 'Overview', link: '/guide/ai/' },
      { text: 'Coding agents', link: '/resources/ai-agents' },
      { text: 'MCP tools', link: '/guide/ai/mcp-tools' },
      { text: 'Live page MCP', link: '/guide/ai/dev-page' },
      { text: 'Guided resume', link: '/guide/ai/guided-resume' },
      {
        text: 'Send context to AI',
        link: '/guide/ai/send-context-webhook',
      },
      { text: 'Agent demo', link: '/guide/ai/agent-demo' },
      {
        text: 'Recording and privacy',
        link: '/guide/ai/recording-and-privacy',
      },
    ],
  },
];

const nav: readonly NavEntry[] = [
  { text: 'Learn', link: '/learn/', activeMatch: '^/learn/' },
  {
    text: 'AI agents',
    link: '/guide/ai/',
    activeMatch: '^/guide/ai/|^/resources/ai-agents$',
  },
  { text: 'Guide', link: '/guide/', activeMatch: '^/guide/' },
  { text: 'Reference', link: '/reference/', activeMatch: '^/reference/' },
  {
    text: 'Packages',
    items: [
      {
        text: '@craft-ts/core',
        link: 'https://www.npmjs.com/package/@craft-ts/core',
      },
      {
        text: '@craft-ts/component',
        link: 'https://www.npmjs.com/package/@craft-ts/component',
      },
      {
        text: '@craft-ts/dev-tools',
        link: 'https://www.npmjs.com/package/@craft-ts/dev-tools',
      },
      {
        text: '@craft-ts/browser',
        link: 'https://www.npmjs.com/package/@craft-ts/browser',
      },
      {
        text: '@craft-ts/style',
        link: 'https://www.npmjs.com/package/@craft-ts/style',
      },
      {
        text: '@craft-ts/style-testing',
        link: 'https://www.npmjs.com/package/@craft-ts/style-testing',
      },
      {
        text: '@craft-ts/i18n',
        link: 'https://www.npmjs.com/package/@craft-ts/i18n',
      },
      {
        text: '@craft-ts/mcp',
        link: 'https://www.npmjs.com/package/@craft-ts/mcp',
      },
    ],
  },
  {
    text: 'Resources',
    activeMatch: '^/resources/',
    items: [
      { text: 'CraftTS Cloud (early access)', link: '/resources/cloud' },
      { text: 'Status and limits', link: '/resources/status' },
      { text: 'Examples', link: '/resources/examples' },
      { text: 'Migration', link: '/resources/migration' },
      { text: 'Benchmarks', link: '/resources/benchmarks' },
      { text: 'Press kit', link: '/resources/press-kit' },
      { text: 'Backlog', link: '/resources/backlog' },
    ],
  },
];

const sidebar: SiteConfig['sidebar'] = {
  '/learn/': learnSidebar,
  '/guide/ai/': aiAgentsSidebar,
  '/guide/': guideSidebar,
  '/reference/': [
    {
      text: 'Reference',
      items: [{ text: 'API index', link: '/reference/' }],
    },
  ],
  '/resources/': resourcesSidebar,
};

/** The site as the navigation describes it, mounted at `base`. */
export const siteAt = (base: string): SiteConfig => ({
  title: '@craft-ts',
  description: 'The frontend framework your compiler understands',
  base,
  nav,
  sidebar,
});

/**
 * What `llms.txt` says before it lists the pages: what CraftTS is, then two ways
 * in, to evaluate it or to write code with it. `version` is the one of the
 * published core package, `linkOf` gives the address of a page from its route.
 */
export const llmsIntro = (
  version: string,
  linkOf: (route: string) => string,
) => ({
  title: 'CraftTS',
  description:
    'CraftTS is an open-source TypeScript frontend framework: components, state, server data, forms, routing, SSR and testing. Missing providers and unhandled failures can be checked by the compiler, route by route.',
  details: [
    `- Version: ${version}. Pre-1.0: the API can change between minor versions.`,
    '- Source: https://github.com/craft-ts/craft-ts (npm: @craft-ts/core)',
    '- It is not an Angular library.',
    '',
    '## Evaluating CraftTS',
    '',
    `- [Status and limits](${linkOf('/resources/status')}): what ships, what is missing, and under which condition the compiler checks.`,
    `- [Benchmarks](${linkOf('/resources/benchmarks')}): what is measured, and against which frameworks.`,
    `- [Generators](${linkOf('/guide/concepts/generators')}): why dependencies are read with yield*.`,
    `- [CraftTS and Angular](${linkOf('/resources/angular')}): the two compared, with sources.`,
    '',
    '## Writing CraftTS code',
    '',
    `- After installing @craft-ts/core, run \`npx -y @craft-ts/mcp\` and read [Coding agents](${linkOf('/resources/ai-agents')}).`,
    `- In local development, the open development tab is driven by the function-registry MCP tool \`page\`: see [the dev page](${linkOf('/guide/ai/dev-page')}).`,
    '- yield* every Craft reader.',
    '- Scaffold architecture/ at bootstrap and run it during a feature; do not add an architecture rule for the feature. Encode a smell there so it cannot recur.',
    '- Keep authored application code within the Craft primitives and service model.',
  ].join('\n'),
});
