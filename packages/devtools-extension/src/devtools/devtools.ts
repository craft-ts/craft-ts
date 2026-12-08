// The DevTools page lives as long as DevTools is open on a tab; it only
// declares the panel, which loads panel.html when first shown.
chrome.devtools.panels.create('CraftTS', 'icons/icon-32.png', 'panel.html');
