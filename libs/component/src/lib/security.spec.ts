// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  assertCraftAttributeName,
  assertCraftTagName,
  CraftDomSecurityError,
  isCraftBlockedElement,
  isCraftMultiUrlAttribute,
  isCraftResourceUrlAttribute,
  isCraftSafeHtml,
  isCraftUnsafeHtml,
  isCraftUrlAttribute,
  safeResourceUrl,
  safeUrl,
  safeUrlList,
  sanitizedHtml,
  unsafeHtml,
  ɵsafeResourceUrlWithin,
  ɵsafeUrlListWithin,
} from './security';

/** Runs `run` and returns the security error code it threw, or `'ok'`. */
function outcome(run: () => unknown): string {
  try {
    run();
    return 'ok';
  } catch (error) {
    if (error instanceof CraftDomSecurityError) return error.code;
    throw error;
  }
}

const BLOCKED = 'CRAFT_DOM_URL_BLOCKED';
const INVALID = 'CRAFT_DOM_URL_INVALID';
const ORIGIN = 'CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED';

describe('safeUrl / safeResourceUrl', () => {
  // [vecteur, navigation (href), ressource (src)]
  const vectors: ReadonlyArray<readonly [string, string, string]> = [
    // Schémas scriptables, toutes graphies que le parseur d'URL normalise.
    ['javascript:alert(1)', BLOCKED, BLOCKED],
    ['JaVaScRiPt:alert(1)', BLOCKED, BLOCKED],
    ['  javascript:alert(1)  ', BLOCKED, BLOCKED],
    ['\tjavascript:alert(1)', BLOCKED, BLOCKED],
    ['\njavascript:alert(1)', BLOCKED, BLOCKED],
    ['\u0001javascript:alert(1)', BLOCKED, BLOCKED],
    ['\u00a0javascript:alert(1)', BLOCKED, BLOCKED],
    ['jav\tascript:alert(1)', BLOCKED, BLOCKED],
    ['java\nscript:alert(1)', BLOCKED, BLOCKED],
    ['java\r\nscript:alert(1)', BLOCKED, BLOCKED],
    ['vbscript:msgbox(1)', BLOCKED, BLOCKED],
    ['VBScript:msgbox(1)', BLOCKED, BLOCKED],
    ['data:text/html,<script>alert(1)</script>', BLOCKED, BLOCKED],
    ['data:text/html;base64,PHNjcmlwdD4=', BLOCKED, BLOCKED],
    ['data:image/png;base64,iVBORw0KGgo=', BLOCKED, BLOCKED],
    ['data:image/svg+xml,<svg onload=alert(1)>', BLOCKED, BLOCKED],
    ['file:///etc/passwd', BLOCKED, BLOCKED],
    ['blob:https://app.test/0000', BLOCKED, BLOCKED],
    ['ftp://files.test/x', BLOCKED, BLOCKED],
    // Hors de l'appel brut, une entité ou un encodage URL n'est pas décodé :
    // le navigateur y lit un chemin relatif, jamais un schéma.
    ['javascript&colon;alert(1)', 'ok', 'ok'],
    ['javascript%3Aalert(1)', 'ok', 'ok'],
    ['%6Aavascript:alert(1)', 'ok', 'ok'],
    // Protocol-relative : sort de l'origine en héritant du schéma.
    ['//evil.test/x', BLOCKED, BLOCKED],
    ['  //evil.test/x', BLOCKED, BLOCKED],
    ['/\\evil.test/x', BLOCKED, BLOCKED],
    ['\\\\evil.test/x', BLOCKED, BLOCKED],
    ['\\/evil.test/x', BLOCKED, BLOCKED],
    ['/\t/evil.test/x', BLOCKED, BLOCKED],
    ['/\n/evil.test/x', BLOCKED, BLOCKED],
    ['\u0001//evil.test/x', BLOCKED, BLOCKED],
    // Relatives : même document.
    ['/users/42', 'ok', 'ok'],
    ['users/42', 'ok', 'ok'],
    ['../up', 'ok', 'ok'],
    ['./here?x=1', 'ok', 'ok'],
    ['?q=1', 'ok', 'ok'],
    ['#section', 'ok', 'ok'],
    // Absolues : la navigation accepte http(s)/mailto/tel ; la ressource
    // accepte http(s) et laisse la politique juger l'origine (`ORIGIN` : refus
    // dès qu'une politique est en jeu et ne la liste pas).
    ['https://example.test/x', 'ok', ORIGIN],
    ['HTTPS://EXAMPLE.TEST/x', 'ok', ORIGIN],
    ['http://example.test/x', 'ok', ORIGIN],
    ['mailto:hello@example.test', 'ok', BLOCKED],
    ['tel:+33100000000', 'ok', BLOCKED],
    // L'origine factice interne n'est pas « la même origine ».
    ['https://craft.invalid/x', 'ok', ORIGIN],
  ];

  for (const [vector, navigation, resource] of vectors) {
    it(`${JSON.stringify(vector)} → href ${navigation}, src ${resource}`, () => {
      expect(outcome(() => safeUrl(vector))).toBe(navigation);
      // Le helper seul ne déclare aucune origine : c'est la politique qui juge.
      expect(outcome(() => safeResourceUrl(vector))).toBe(
        resource === ORIGIN ? 'ok' : resource,
      );
      // Tenu à une politique qui ne liste rien, le renderer refuse l'origine.
      expect(outcome(() => ɵsafeResourceUrlWithin(vector, []))).toBe(resource);
    });
  }

  it('returns the trimmed URL it accepted', () => {
    expect(safeUrl('  /users/42 ')).toBe('/users/42');
    expect(safeResourceUrl('\n/img/a.png\t')).toBe('/img/a.png');
  });

  it('maps empty values to an empty URL and refuses non-strings', () => {
    expect(safeUrl('')).toBe('');
    expect(safeUrl(null)).toBe('');
    expect(safeUrl(undefined)).toBe('');
    expect(outcome(() => safeUrl(42))).toBe(INVALID);
    expect(outcome(() => safeUrl({ toString: () => '/x' }))).toBe(INVALID);
    expect(outcome(() => safeResourceUrl(new URL('https://a.test')))).toBe(
      INVALID,
    );
  });

  it('opens a navigation scheme only when the caller lists it', () => {
    expect(
      safeUrl('data:image/png;base64,iVBORw0KGgo=', {
        allowedSchemes: ['data:'],
      }),
    ).toBe('data:image/png;base64,iVBORw0KGgo=');
    // La liste remplace le défaut : https n'est plus accepté implicitement.
    expect(
      outcome(() =>
        safeUrl('https://example.test', { allowedSchemes: ['mailto:'] }),
      ),
    ).toBe(BLOCKED);
    // Les relatives restent valides quelle que soit la liste.
    expect(safeUrl('/x', { allowedSchemes: [] })).toBe('/x');
  });

  it('never lets a resource URL leave http(s), even with an allowed scheme list', () => {
    expect(
      outcome(() =>
        ɵsafeResourceUrlWithin('data:image/png;base64,iVBORw0KGgo=', [], {
          allowedSchemes: ['data:'],
        }),
      ),
    ).toBe(BLOCKED);
    expect(
      outcome(() => ɵsafeResourceUrlWithin('javascript:alert(1)', ['null'])),
    ).toBe(BLOCKED);
  });

  it('compares resource origins exactly', () => {
    const allowedOrigins = ['https://cdn.example.test'];
    expect(
      ɵsafeResourceUrlWithin('https://cdn.example.test/a.js', allowedOrigins),
    ).toBe('https://cdn.example.test/a.js');
    for (const foreign of [
      'http://cdn.example.test/a.js',
      'https://cdn.example.test:8443/a.js',
      'https://cdn.example.test.evil.test/a.js',
      'https://evil.test/cdn.example.test/a.js',
      'https://cdn.example.test@evil.test/a.js',
    ]) {
      expect(
        outcome(() => ɵsafeResourceUrlWithin(foreign, allowedOrigins)),
      ).toBe(ORIGIN);
    }
  });
});

describe('safeUrlList (srcset, ping)', () => {
  it('keeps descriptors and normalises separators', () => {
    expect(safeUrlList(' /a.png 1x ,, /b.png   2x ', true)).toBe(
      '/a.png 1x, /b.png 2x',
    );
    expect(safeUrlList('/a.png 480w, /b.png 800w', true)).toBe(
      '/a.png 480w, /b.png 800w',
    );
    expect(safeUrlList('', true)).toBe('');
  });

  it('rejects the whole list as soon as one candidate is unsafe', () => {
    for (const list of [
      '/a.png 1x, javascript:alert(1) 2x',
      '/a.png 1x, JAVASCRIPT:alert(1) 2x',
      'data:image/png;base64,AAAA 1x',
      '/a.png 1x, //evil.test/b.png 2x',
      '/a.png 1x, /\\evil.test/b.png 2x',
      '/a.png 1x, https://evil.test/b.png 2x',
    ]) {
      expect(outcome(() => ɵsafeUrlListWithin(list, []))).not.toBe('ok');
    }
  });

  it('applies navigation rules to a ping list and resource rules to a srcset', () => {
    const list = 'https://metrics.example.test/a, /b';
    expect(safeUrlList(list, false)).toBe(list);
    // A resource list names no origin either: the policy judges it.
    expect(safeUrlList(list, true)).toBe(list);
    expect(outcome(() => ɵsafeUrlListWithin(list, []))).toBe(ORIGIN);
    expect(ɵsafeUrlListWithin(list, ['https://metrics.example.test'])).toBe(
      list,
    );
    expect(outcome(() => safeUrlList('mailto:a@b.test', false))).toBe('ok');
    expect(outcome(() => safeUrlList('mailto:a@b.test', true))).toBe(BLOCKED);
  });

  it('refuses a non-string list', () => {
    expect(outcome(() => safeUrlList(['/a.png'], true))).toBe(INVALID);
    expect(outcome(() => safeUrlList(undefined, true))).toBe(INVALID);
  });
});

/* ------------------------------------------------------------------ *
 * sanitizedHtml: every output is parsed back by a real HTML parser
 * (jsdom), and the resulting tree is checked against the invariants the
 * sanitizer promises, whatever the vector.
 * ------------------------------------------------------------------ */

const FORBIDDEN_ELEMENTS = new Set([
  'script',
  'style',
  'iframe',
  'frame',
  'object',
  'embed',
  'svg',
  'math',
  'template',
  'noscript',
  'textarea',
  'title',
  'base',
  'meta',
  'link',
  'form',
  'input',
  'button',
  'body',
  'html',
]);
const FORBIDDEN_ATTRIBUTES = new Set(['id', 'name', 'style', 'srcdoc']);
const NAVIGATION_ATTRIBUTES = new Set(['href', 'cite']);
const RESOURCE_ATTRIBUTES = new Set(['src', 'srcset', 'poster', 'data']);

function parse(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

function assertInvariants(html: string): void {
  const elements = [...parse(html).querySelectorAll('*')];
  for (const element of elements) {
    const tag = element.localName;
    expect(FORBIDDEN_ELEMENTS.has(tag), `<${tag}> in ${html}`).toBe(false);
    expect(element.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
    for (const { name, value } of [...element.attributes]) {
      expect(() => assertCraftAttributeName(name)).not.toThrow();
      expect(name.startsWith('on'), `${name} in ${html}`).toBe(false);
      expect(FORBIDDEN_ATTRIBUTES.has(name), `${name} in ${html}`).toBe(false);
      if (NAVIGATION_ATTRIBUTES.has(name)) {
        expect(outcome(() => safeUrl(value))).toBe('ok');
      }
      if (RESOURCE_ATTRIBUTES.has(name)) {
        expect(
          outcome(() =>
            name === 'srcset'
              ? safeUrlList(value, true)
              : safeResourceUrl(value),
          ),
        ).toBe('ok');
      }
    }
    if (tag === 'a' && element.getAttribute('target') === '_blank') {
      const rel = (element.getAttribute('rel') ?? '').split(/\s+/);
      expect(rel).toContain('noopener');
      expect(rel).toContain('noreferrer');
    }
  }
}

describe('sanitizedHtml', () => {
  // [vecteur, sortie exacte attendue]
  const vectors: ReadonlyArray<readonly [string, string]> = [
    // javascript: dans un attribut, toutes graphies décodées par le navigateur.
    ['<a href="javascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="JaVaScRiPt:alert(1)">x</a>', '<a>x</a>'],
    ['<a href=javascript:alert(1)>x</a>', '<a>x</a>'],
    ['<a href=" javascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="java\tscript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="java\nscript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="jav&#x09;ascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="jav&Tab;ascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="java&NewLine;script:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="javascript&colon;alert(1)">x</a>', '<a>x</a>'],
    ['<a href="&#106;avascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="&#106avascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="&#0000106;avascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="&#x6A;avascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="&#X6a;avascript:alert(1)">x</a>', '<a>x</a>'],
    ['<a href="vbscript:msgbox(1)">x</a>', '<a>x</a>'],
    ['<a href="data:text/html,<script>alert(1)</script>">x</a>', '<a>x</a>'],
    [
      '<blockquote cite="javascript:alert(1)">q</blockquote>',
      '<blockquote>q</blockquote>',
    ],
    // Protocol-relative et équivalents.
    ['<a href="//evil.test">x</a>', '<a>x</a>'],
    ['<a href="/\\evil.test">x</a>', '<a>x</a>'],
    ['<a href="\\\\evil.test">x</a>', '<a>x</a>'],
    ['<img src="//evil.test/x.png">', '<img>'],
    // data: : refusé en ressource (image comprise) et en navigation.
    ['<img src="data:image/png;base64,iVBORw0KGgo=">', '<img>'],
    ['<img src="data:text/html,<script>alert(1)</script>">', '<img>'],
    ['<img src="https://evil.test/x.png" alt="a">', '<img alt="a">'],
    // srcset multi-candidats : un candidat dangereux retire l'attribut.
    [
      '<img srcset="/a.png 1x, javascript:alert(1) 2x" src="/a.png">',
      '<img src="/a.png">',
    ],
    // Attributs on* et assimilés.
    ['<img src=x onerror=alert(1)>', '<img src="x">'],
    ['<img src="x" ONERROR="alert(1)">', '<img src="x">'],
    ['<img src=x onerror = alert(1)>', '<img src="x">'],
    ['<p onclick="alert(1)" onmouseover=alert(1)>x</p>', '<p>x</p>'],
    [
      '<div style="background:url(javascript:alert(1))">x</div>',
      '<div>x</div>',
    ],
    ['<p id="clobber" name="clobber">x</p>', '<p>x</p>'],
    ['<span data-x"onmouseover=alert(1)>x</span>', '<span>x</span>'],
    [
      '<span data-ok="1" aria-label="l" role="note">x</span>',
      '<span data-ok="1" aria-label="l" role="note">x</span>',
    ],
    // Éléments à contenu brut : abandonnés avec leur contenu.
    ['<script>alert(1)</script>ok', 'ok'],
    ['<SCRIPT >alert(1)</SCRIPT >ok', 'ok'],
    ['<script>alert(1)</ script >ok', 'ok'],
    ['<style>@import url(https://evil.test/x.css)</style>ok', 'ok'],
    ['<iframe src="https://evil.test"></iframe>ok', 'ok'],
    [
      '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe>ok',
      'ok',
    ],
    ['<svg/onload=alert(1)></svg>ok', 'ok'],
    ['<svg><script>alert(1)</script></svg>ok', 'ok'],
    [
      '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>ok',
      'ok',
    ],
    ['<math><mi xlink:href="javascript:alert(1)">x</mi></math>ok', 'ok'],
    ['<object data="https://evil.test/x.swf"></object>ok', 'ok'],
    ['<template><img src=x onerror=alert(1)></template>ok', 'ok'],
    ['<textarea><img src=x onerror=alert(1)></textarea>ok', 'ok'],
    // Un élément brut non refermé avale la suite plutôt que de la laisser passer.
    ['<script>alert(1)<p>after</p>', ''],
    // Éléments qui réécrivent le document.
    ['<base href="https://evil.test/">ok', 'ok'],
    ['<meta http-equiv="refresh" content="0;url=https://evil.test">ok', 'ok'],
    ['<form action="https://evil.test"><b>x</b></form>', '<b>x</b>'],
    ['<body onload=alert(1)>x', 'x'],
    // Commentaires, déclarations, instructions de traitement.
    ['<!-- <script>alert(1)</script> -->ok', 'ok'],
    ['<!--><script>alert(1)</script>-->ok', 'ok'],
    ['<!DOCTYPE html><?xml version="1.0"?>ok', 'ok'],
    ['<!-- jamais fermé <img src=x onerror=alert(1)>', ''],
    // Reconstruction : retirer un motif ne doit pas assembler une balise.
    ['<scr<script>ipt>alert(1)</scr</script>ipt>', 'ipt&gt;alert(1)ipt&gt;'],
    // Texte : < et > réencodés, entités décodées puis réencodées.
    ['a < b > c', 'a &lt; b &gt; c'],
    [
      '&lt;script&gt;alert(1)&lt;/script&gt;',
      '&lt;script&gt;alert(1)&lt;/script&gt;',
    ],
    ['5 &amp; 6', '5 &amp; 6'],
    // Valeurs d'attribut : guillemets et chevrons échappés.
    [
      `<a href="/x" title='a"b<c'>x</a>`,
      '<a href="/x" title="a&quot;b&lt;c">x</a>',
    ],
    // target et rel.
    [
      '<a href="/x" target="_blank">x</a>',
      '<a href="/x" target="_blank" rel="noopener noreferrer">x</a>',
    ],
    [
      '<a rel="nofollow" target="_blank" href="/x">x</a>',
      '<a target="_blank" href="/x" rel="nofollow noopener noreferrer">x</a>',
    ],
    ['<a href="/x" target="_top">x</a>', '<a href="/x">x</a>'],
    ['<a href="/x" target="_self">x</a>', '<a href="/x" target="_self">x</a>'],
  ];

  for (const [vector, expected] of vectors) {
    it(`sanitizes ${JSON.stringify(vector).slice(0, 70)}`, () => {
      const html = sanitizedHtml(vector).value;
      expect(html).toBe(expected);
      assertInvariants(html);
      // Repasser la sortie dans le sanitizer ne la change plus.
      expect(sanitizedHtml(html).value).toBe(html);
    });
  }

  it('keeps an allowed absolute resource origin', () => {
    expect(
      sanitizedHtml('<img src="https://cdn.example.test/a.png">', {
        allowedOrigins: ['https://cdn.example.test'],
      }).value,
    ).toBe('<img src="https://cdn.example.test/a.png">');
  });

  it('balances nesting it did not receive balanced', () => {
    expect(sanitizedHtml('<ul><li>a<li>b</ul>').value).toBe(
      '<ul><li>a<li>b</li></li></ul>',
    );
    expect(sanitizedHtml('<b><i>x</b>y</i>').value).toBe('<b><i>x</i></b>y');
    expect(sanitizedHtml('<br/><hr /><p/>').value).toBe('<br><hr><p></p>');
  });

  it('escapes a lone < instead of opening a tag', () => {
    expect(sanitizedHtml('1 <2 and <').value).toBe('1 &lt;2 and &lt;');
  });

  it('marks its output as safe and the escape hatch as unsafe', () => {
    const safe = sanitizedHtml('<b>x</b>');
    expect(isCraftSafeHtml(safe)).toBe(true);
    expect(isCraftUnsafeHtml(safe)).toBe(false);
    expect(Object.isFrozen(safe)).toBe(true);

    const raw = unsafeHtml('<script>trusted()</script>');
    expect(raw.value).toBe('<script>trusted()</script>');
    expect(isCraftUnsafeHtml(raw)).toBe(true);
    expect(isCraftSafeHtml(raw)).toBe(false);
    // Une forme structurelle ne suffit pas : la marque est un symbole privé.
    expect(isCraftSafeHtml({ value: '<b>x</b>' })).toBe(false);
    expect(isCraftSafeHtml(null)).toBe(false);
    expect(isCraftSafeHtml('<b>x</b>')).toBe(false);
  });

  it('refuses a non-string input', () => {
    for (const value of [undefined, null, 1, ['<b>x</b>']]) {
      expect(outcome(() => sanitizedHtml(value))).toBe(
        'CRAFT_DOM_HTML_INVALID',
      );
    }
  });
});

describe('attribute and element classification', () => {
  it('classifies URL attributes case-insensitively', () => {
    for (const name of [
      'href',
      'HREF',
      'xlink:href',
      'src',
      'srcset',
      'action',
      'formaction',
      'ping',
    ]) {
      expect(isCraftUrlAttribute(name)).toBe(true);
    }
    expect(isCraftUrlAttribute('title')).toBe(false);
    expect(isCraftResourceUrlAttribute('SRC')).toBe(true);
    expect(isCraftResourceUrlAttribute('href')).toBe(false);
    expect(isCraftMultiUrlAttribute('srcset')).toBe(true);
    expect(isCraftMultiUrlAttribute('ping')).toBe(true);
    expect(isCraftMultiUrlAttribute('src')).toBe(false);
    expect(isCraftBlockedElement('BASE')).toBe(true);
    expect(isCraftBlockedElement('meta')).toBe(true);
    expect(isCraftBlockedElement('div')).toBe(false);
  });

  it('rejects names that would break out of their markup', () => {
    for (const tag of ['img src=x', 'a"', 'x>', '1a', '', 'my_tag']) {
      expect(outcome(() => assertCraftTagName(tag))).toBe(
        'CRAFT_DOM_TAG_NAME_INVALID',
      );
    }
    expect(assertCraftTagName('my-element')).toBe('my-element');
    for (const name of ['x onload', 'a"', "a'", 'a>', 'a=b', '', '-a', 'a/b']) {
      expect(outcome(() => assertCraftAttributeName(name))).toBe(
        'CRAFT_DOM_ATTRIBUTE_NAME_INVALID',
      );
    }
    for (const name of ['data-x', 'aria-label', 'xlink:href', '_x', 'a.b']) {
      expect(assertCraftAttributeName(name)).toBe(name);
    }
  });
});

describe('subdomain pattern of the allowed resource origins', () => {
  const check = (url: string, entry = 'https://*.example.com') =>
    outcome(() =>
      ɵsafeResourceUrlWithin(url, [entry], { originPatterns: true }),
    );

  it.each([
    'https://cdn.example.com/a.png',
    'https://a.b.example.com/a.png',
    'https://CDN.EXAMPLE.com/a.png',
    'https://cdn.example.com:443/a.png',
    // A real subdomain, read in punycode.
    'https://évil.example.com/a.png',
  ])('accepts %s', (url) => {
    expect(check(url)).toBe('ok');
  });

  it.each([
    'https://example.com/a.png',
    'https://evilexample.com/a.png',
    'https://cdn.example.com.evil.test/a.png',
    'https://cdn.example.com@evil.test/a.png',
    'https://evil.test/cdn.example.com/a.png',
    'https://evil.test?.example.com',
    'https://evil.test#.example.com',
    'https://evil.test\\.example.com/a.png',
    'http://cdn.example.com/a.png',
    'https://cdn.example.com:8443/a.png',
    'https://cdn.example.com./a.png',
    'https://.example.com/a.png',
  ])('refuses %s', (url) => {
    expect(check(url)).toBe(ORIGIN);
  });

  it('refuses a protocol-relative URL of a covered host', () => {
    expect(check('//cdn.example.com/a.png')).toBe(BLOCKED);
  });

  it('holds a pattern to its port', () => {
    const entry = 'https://*.example.com:8443';

    expect(check('https://cdn.example.com:8443/a.png', entry)).toBe('ok');
    expect(check('https://cdn.example.com/a.png', entry)).toBe(ORIGIN);
  });

  it('covers each candidate of a list', () => {
    const list = (value: string) =>
      outcome(() =>
        ɵsafeUrlListWithin(value, ['https://*.example.com'], {
          originPatterns: true,
        }),
      );

    expect(
      list('https://a.example.com/1.png 1x, https://b.example.com/2.png 2x'),
    ).toBe('ok');
    expect(
      list('https://a.example.com/1.png 1x, https://evil.test/2.png 2x'),
    ).toBe(ORIGIN);
  });

  // `URL` accepts `*` in a host, so the entry is also a URL of its own.
  it.each(['https://cdn.example.com/a.js', 'https://*.example.com/a.js'])(
    'gives %s nothing without the option',
    (url) => {
      expect(
        outcome(() => ɵsafeResourceUrlWithin(url, ['https://*.example.com'])),
      ).toBe(ORIGIN);
    },
  );

  it('does not widen the sanitized markup', () => {
    for (const url of [
      'https://cdn.example.com/a.png',
      'https://*.example.com/a.png',
    ]) {
      expect(
        sanitizedHtml(`<img src="${url}">`, {
          allowedOrigins: ['https://*.example.com'],
        }).value,
      ).toBe('<img>');
    }
  });
});
