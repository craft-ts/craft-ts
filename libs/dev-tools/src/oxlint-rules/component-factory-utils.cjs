/**
 * The factories that declare a component. A rule that looks for components asks
 * here: with a name missing from this list, its check is silent on them.
 */
const COMPONENT_FACTORIES = Object.freeze([
  'craftComponent',
  'craftGenericComponent',
]);

const isComponentFactory = (name) => COMPONENT_FACTORIES.includes(name);

module.exports = { COMPONENT_FACTORIES, isComponentFactory };
