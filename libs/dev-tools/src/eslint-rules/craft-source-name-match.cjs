const { createNameMatchRule } = require('./craft-name-match-utils.cjs');

module.exports = createNameMatchRule({
  calleeName: 'source$',
  description:
    "Ensure source$(name) is called with a string literal first argument that matches the declared variable, class property, or object property name, and that source$<T, 'name'>('name') repeats it as its second type argument once T is written.",
  supportsObjectConfigForm: false,
  nameTypeArgumentIndex: 1,
});
