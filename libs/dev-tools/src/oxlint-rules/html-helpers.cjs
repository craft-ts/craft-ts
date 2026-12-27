'use strict';

/** Named HTML helpers exported from `@craft-ts/component` hyperscript. */
const NAMED_HTML_HELPERS = [
  'a',
  'area',
  'article',
  'aside',
  'button',
  'caption',
  'dialog',
  'div',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'i',
  'iframe',
  'img',
  'input',
  'label',
  'legend',
  'li',
  'main',
  'nav',
  'ol',
  'option',
  'p',
  'pre',
  'section',
  'select',
  'small',
  'span',
  'strong',
  'svg',
  'table',
  'tbody',
  'td',
  'textarea',
  'th',
  'thead',
  'tr',
  'ul',
];

const NAMED_HTML_HELPER_SET = new Set(NAMED_HTML_HELPERS);

const HEADING_HELPERS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const INTERACTIVE_TAGS = new Set([
  'a',
  'button',
  'input',
  'select',
  'textarea',
  'iframe',
]);

const NONINTERACTIVE_TAGS = new Set([
  'div',
  'span',
  'p',
  'li',
  'ul',
  'ol',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'figure',
  'figcaption',
  'caption',
  'td',
  'th',
  'tr',
]);

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'switch',
  'tab',
  'checkbox',
  'combobox',
  'listbox',
  'searchbox',
  'slider',
  'spinbutton',
  'textbox',
  'menu',
  'menubar',
  'tablist',
  'radiogroup',
  'tree',
  'treeitem',
  'treegrid',
  'grid',
  'gridcell',
  'row',
]);

/**
 * Widgets whose keyboard handler sits on the container while the focus may be
 * held by one of its items (ARIA composite pattern).
 */
const COMPOSITE_ROLES = new Set([
  'grid',
  'listbox',
  'menu',
  'menubar',
  'radiogroup',
  'row',
  'tablist',
  'tree',
  'treegrid',
]);

module.exports = {
  NAMED_HTML_HELPERS,
  NAMED_HTML_HELPER_SET,
  HEADING_HELPERS,
  INTERACTIVE_TAGS,
  NONINTERACTIVE_TAGS,
  INTERACTIVE_ROLES,
  COMPOSITE_ROLES,
};
