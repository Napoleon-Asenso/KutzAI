#!/usr/bin/env node
/**
 * build-tokens.js
 * ---------------------------------------------------------------------------
 * Splits the Figma-exported `token.css` into layer-specific CSS files while
 * keeping track of which tokens are primitives and which are semantics.
 *
 * Input : C:\Dev\token.css  (CSS custom properties)
 * Output: C:\Dev\dist\tokens\
 *           primitives.css
 *           semantics.css
 *           theme.css
 *           highcharts.css
 *           index.css
 *           tokens.json
 *
 * Usage:
 *   node build-tokens.js
 *   node build-tokens.js --input token.css --out dist/tokens
 *   node build-tokens.js token.css dist/tokens
 *
 * No dependencies. Node 18+.
 * ---------------------------------------------------------------------------
 */

'use strict';

const fs = require('fs');
const path = require('path');

/* --------------------------------------------------------------------------
   Layer configuration
   -------------------------------------------------------------------------- */

const LAYERS = {
  primitives: {
    prefix: '--primitives-',
    collection: 'Primitives',
    modes: ['default'],
    baseMode: 'default',
    file: 'primitives.css',
    title: 'PRIMITIVES',
  },
  semantics: {
    prefix: '--semantics-',
    collection: 'Semantics',
    modes: ['web', 'tablet', 'mobile'],
    baseMode: 'web',
    file: 'semantics.css',
    title: 'SEMANTICS',
  },
  theme: {
    prefix: '--theme-',
    collection: 'Theme',
    modes: ['light', 'dark'],
    baseMode: 'light',
    file: 'theme.css',
    title: 'THEME',
  },
  highcharts: {
    prefix: '--highcharts-',
    collection: 'Highcharts Core',
    modes: ['light', 'dark'],
    baseMode: 'light',
    file: 'highcharts.css',
    title: 'HIGHCHARTS CORE',
  },
};

// Import order matters only for readability: primitives -> semantics -> theme.
const LAYER_ORDER = ['primitives', 'semantics', 'theme', 'highcharts'];

const GROUP_ORDER = {
  primitives: [
    'color / key',
    'color / primary',
    'color / secondary',
    'color / tertiary',
    'color / neutral',
    'color / neutral-variant',
    'color / error',
    'color / warning',
    'color / success',
    'number',
    'font / family',
    'font / style',
  ],
  semantics: [
    'typography',
    'spacing',
    'layout',
    'shape',
    'state',
    'elevation',
    'effect',
  ],
  theme: [
    'primary',
    'secondary',
    'tertiary',
    'error',
    'warning',
    'success',
    'surface',
    'inverse',
    'outline',
    'scrim',
    'shadow',
    'state',
    'elevation',
  ],
  highcharts: [
    'background',
    'neutral',
    'title',
    'subtitle',
    'pane',
    'colors',
  ],
};

const BASE_MODE = {
  primitives: 'default',
  semantics: 'web',
  theme: 'light',
  highcharts: 'light',
};

// The Figma Semantics modes use these max-width breakpoints.
// Expressed in rem so the layout follows the browser/device font-size setting.
// At the 16px root these equal 1199.98px and 599.98px.
const BREAKPOINTS = {
  tablet: 74.99875,
  mobile: 37.49875,
};

/* --------------------------------------------------------------------------
   CSS parsing
   -------------------------------------------------------------------------- */

function normalizeSpace(value) {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Collapses the whitespace that a multi-line declaration leaves behind,
 * e.g. "color-mix( in srgb, ... , transparent )" -> "color-mix(in srgb, ..., transparent)".
 */
function tidyValue(value) {
  return normalizeSpace(value)
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s*,\s*/g, ', ');
}

/**
 * Removes comments without touching strings or the inside of url(...).
 */
function stripComments(css) {
  let out = '';
  let i = 0;
  let quote = null;

  while (i < css.length) {
    const ch = css[i];

    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += css[i + 1] || '';
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Minimal CSS parser. Produces a tree of:
 *   { type: 'rule', selector, nodes }
 *   { type: 'atrule', name, params, nodes }
 *   { type: 'declaration', name, value }
 */
function parseStylesheet(source) {
  const text = stripComments(source);
  let i = 0;

  function parseNodes(stopAtBrace) {
    const nodes = [];
    let buffer = '';

    while (i < text.length) {
      const ch = text[i];

      if (ch === '{') {
        const prelude = normalizeSpace(buffer);
        buffer = '';

        if (!prelude) {
          throw new Error('Empty selector before "{"');
        }

        i += 1;
        const children = parseNodes(true);

        if (prelude.startsWith('@')) {
          const match = prelude.match(/^@([\w-]+)\s*([\s\S]*)$/);
          if (!match) throw new Error(`Unsupported at-rule: ${prelude}`);
          nodes.push({
            type: 'atrule',
            name: match[1],
            params: normalizeSpace(match[2]),
            nodes: children,
          });
        } else {
          nodes.push({
            type: 'rule',
            selector: prelude,
            nodes: children,
          });
        }
        continue;
      }

      if (ch === '}') {
        i += 1;

        if (!stopAtBrace) {
          throw new Error('Unexpected "}"');
        }

        if (buffer.trim()) {
          throw new Error(`Unexpected text before "}": ${buffer.trim()}`);
        }

        return nodes;
      }

      if (ch === ';') {
        const chunk = buffer.trim();
        buffer = '';
        i += 1;

        if (!chunk) continue;

        const colon = chunk.indexOf(':');
        if (colon === -1) {
          throw new Error(`Invalid declaration: ${chunk}`);
        }

        nodes.push({
          type: 'declaration',
          name: chunk.slice(0, colon).trim(),
          value: tidyValue(chunk.slice(colon + 1)),
        });
        continue;
      }

      buffer += ch;
      i += 1;
    }

    if (buffer.trim()) {
      throw new Error(`Unexpected end of stylesheet near: ${buffer.trim().slice(0, 80)}`);
    }

    if (stopAtBrace) {
      throw new Error('Missing closing "}"');
    }

    return nodes;
  }

  return parseNodes(false);
}

function collectDeclarations(nodes, atrules = [], out = []) {
  for (const node of nodes) {
    if (node.type === 'atrule') {
      collectDeclarations(node.nodes, atrules.concat(node), out);
      continue;
    }

    if (node.type === 'rule') {
      for (const child of node.nodes) {
        if (child.type === 'declaration') {
          out.push({
            name: child.name,
            value: child.value,
            selector: node.selector,
            atrules,
          });
        } else {
          throw new Error(`Nested ${child.type} inside "${node.selector}" is not supported`);
        }
      }
      continue;
    }

    throw new Error(`Declaration "${node.name}" appears outside a rule`);
  }

  return out;
}

/* --------------------------------------------------------------------------
   Token classification
   -------------------------------------------------------------------------- */

function layerForToken(name) {
  for (const layerId of Object.keys(LAYERS)) {
    if (name.startsWith(LAYERS[layerId].prefix)) return layerId;
  }
  return null;
}

function parseSelector(selector, tokenName) {
  const compact = selector.replace(/\s+/g, '');

  if (compact === ':root') {
    return { theme: null };
  }

  const match = compact.match(/^(?::root|html)?\[data-theme=["']?(light|dark)["']?\]$/);
  if (match) {
    return { theme: match[1] };
  }

  throw new Error(`Unsupported selector "${selector}" for ${tokenName}`);
}

function modeFor(layerId, theme, atrules, tokenName) {
  let media = null;

  for (const at of atrules) {
    if (at.name !== 'media') {
      throw new Error(`Unsupported @${at.name} around ${tokenName}`);
    }

    const widthMatch = at.params.match(/max-width\s*:\s*([\d.]+)\s*(rem|px)/);
    if (!widthMatch) {
      throw new Error(`Unsupported media query "${at.params}" around ${tokenName}`);
    }

    // Token breakpoints are rem-based. Accept px input as well so a fresh
    // Figma export (which uses px) still maps onto the same modes.
    const width =
      widthMatch[2] === 'rem'
        ? Number(widthMatch[1])
        : Number(widthMatch[1]) / 16;
    let next = null;

    if (Math.abs(width - BREAKPOINTS.tablet) < 0.01) next = 'tablet';
    else if (Math.abs(width - BREAKPOINTS.mobile) < 0.01) next = 'mobile';
    else throw new Error(`Unrecognized breakpoint ${width}rem around ${tokenName}`);

    if (media && media !== next) {
      throw new Error(`Nested responsive modes around ${tokenName}`);
    }

    media = next;
  }

  if (layerId === 'primitives') {
    if (theme || media) {
      throw new Error(`Primitives token ${tokenName} must be declared in :root only`);
    }
    return 'default';
  }

  if (layerId === 'theme' || layerId === 'highcharts') {
    if (media) {
      throw new Error(`${layerId} token ${tokenName} cannot be inside a media query`);
    }
    return theme || 'light';
  }

  if (layerId === 'semantics') {
    if (theme) {
      throw new Error(`Semantics token ${tokenName} cannot be inside [data-theme]`);
    }
    return media || 'web';
  }

  throw new Error(`Unknown layer for ${tokenName}`);
}

function groupFor(layerId, name) {
  const def = LAYERS[layerId];
  const rest = name.slice(def.prefix.length);
  const parts = rest.split('-');

  if (layerId === 'primitives') {
    if (parts[0] === 'color') {
      if (parts[1] === 'neutral' && parts[2] === 'variant') {
        return 'color / neutral-variant';
      }
      return `color / ${parts[1]}`;
    }
    if (parts[0] === 'font') {
      return `font / ${parts[1]}`;
    }
    return parts[0];
  }

  if (layerId === 'semantics') {
    return parts[0];
  }

  if (layerId === 'theme') {
    const role = rest.replace(/^color-/, '');

    if (role.startsWith('state-')) return 'state';
    if (role.startsWith('elevation-')) return 'elevation';
    if (role === 'surface' || role.startsWith('surface-')) return 'surface';
    if (role === 'on-surface' || role.startsWith('on-surface-')) return 'surface';
    if (role === 'inverse-surface' || role === 'inverse-on-surface' || role === 'inverse-primary') {
      return 'inverse';
    }
    if (role === 'outline' || role.startsWith('outline-')) return 'outline';
    if (role === 'scrim') return 'scrim';
    if (role === 'shadow') return 'shadow';

    for (const base of ['primary', 'secondary', 'tertiary', 'error', 'warning', 'success']) {
      if (role === base || role.startsWith(`${base}-`)) return base;
      if (role === `on-${base}` || role.startsWith(`on-${base}-`)) return base;
    }

    return 'other';
  }

  if (layerId === 'highcharts') {
    if (rest.startsWith('background')) return 'background';
    if (rest.startsWith('neutral')) return 'neutral';
    if (rest.startsWith('title')) return 'title';
    if (rest.startsWith('subtitle')) return 'subtitle';
    if (rest.startsWith('pane')) return 'pane';
    if (/^color-\d+/.test(rest)) return 'colors';
    return 'other';
  }

  return 'other';
}

/* --------------------------------------------------------------------------
   Output helpers
   -------------------------------------------------------------------------- */

function orderedGroups(layerId, groups) {
  const preferred = GROUP_ORDER[layerId] || [];
  const rank = new Map(preferred.map((group, index) => [group, index]));

  return [...groups].sort((a, b) => {
    const rankA = rank.has(a) ? rank.get(a) : Number.MAX_SAFE_INTEGER;
    const rankB = rank.has(b) ? rank.get(b) : Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return a.localeCompare(b);
  });
}

function renderGroup(group, mode, indent = '  ') {
  const lines = [`${indent}/* ${group.name} */`];
  for (const token of group.tokens) {
    lines.push(`${indent}${token.name}: ${token.modes[mode]};`);
  }
  return lines.join('\n');
}

function renderRule(selector, groups, mode, baseDeclarations = []) {
  const blocks = [];

  if (baseDeclarations.length) {
    blocks.push(baseDeclarations.map((declaration) => `  ${declaration}`).join('\n'));
  }

  blocks.push(groups.map((group) => renderGroup(group, mode)).join('\n\n'));

  return `${selector} {\n${blocks.join('\n\n')}\n}`;
}

function indentBlock(text, indent) {
  return text
    .split('\n')
    .map((line) => (line ? indent + line : line))
    .join('\n');
}

function renderHeader(data, sourceName) {
  const def = data.def;
  return [
    '/* ==========================================================================',
    `   ${def.title}`,
    `   Generated from ${sourceName} by build-tokens.js`,
    `   Collection: ${def.collection}`,
    `   Modes: ${def.modes.join(', ')}`,
    `   Tokens: ${data.tokens.length}`,
    '   Do not edit by hand - rerun the build script instead.',
    '   ========================================================================== */',
  ].join('\n');
}

function renderPrimitives(data, sourceName) {
  return [
    renderHeader(data, sourceName),
    renderRule(':root', data.modes.default, 'default'),
    '',
  ].join('\n\n');
}

function renderThemeLike(data, sourceName) {
  const sections = [
    renderHeader(data, sourceName),
    '/* Light (default) */',
    renderRule(':root', data.modes.light, 'light', ['color-scheme: light;']),
    '/* Dark - follows the browser or OS color scheme */',
    `@media (prefers-color-scheme: dark) {\n${indentBlock(
      renderRule(':root', data.modes.dark, 'dark', ['color-scheme: dark;']),
      '  '
    )}\n}`,
    '/* Light - explicit override for a future in-app theme switch */',
    renderRule('[data-theme="light"]', data.modes.light, 'light', ['color-scheme: light;']),
    '/* Dark - explicit override for a future in-app theme switch */',
    renderRule('[data-theme="dark"]', data.modes.dark, 'dark', ['color-scheme: dark;']),
    '',
  ];
  return sections.join('\n\n');
}

function renderSemantics(data, sourceName) {
  const sections = [
    renderHeader(data, sourceName),
    '/* Web (default) */',
    renderRule(':root', data.modes.web, 'web'),
  ];

  if (data.modes.tablet.length) {
    sections.push(
      '/* Tablet */',
      `@media (max-width: ${BREAKPOINTS.tablet}rem) {\n${indentBlock(
        renderRule(':root', data.modes.tablet, 'tablet'),
        '  '
      )}\n}`
    );
  }

  if (data.modes.mobile.length) {
    sections.push(
      '/* Mobile */',
      `@media (max-width: ${BREAKPOINTS.mobile}rem) {\n${indentBlock(
        renderRule(':root', data.modes.mobile, 'mobile'),
        '  '
      )}\n}`
    );
  }

  sections.push('');
  return sections.join('\n\n');
}

function renderIndex(sourceName) {
  return [
    '/* ==========================================================================',
    '   DESIGN TOKENS - ENTRY POINT',
    `   Generated from ${sourceName} by build-tokens.js`,
    '   Import this file once, before application styles.',
    '   ========================================================================== */',
    '',
    '@import "./primitives.css";',
    '@import "./semantics.css";',
    '@import "./theme.css";',
    '@import "./highcharts.css";',
    '',
  ].join('\n');
}

/* --------------------------------------------------------------------------
   Main
   -------------------------------------------------------------------------- */

function build(inputPath, outDir) {
  const sourceName = path.basename(inputPath);
  const css = fs.readFileSync(inputPath, 'utf8');
  const declarations = collectDeclarations(parseStylesheet(css));

  const records = [];
  for (const declaration of declarations) {
    const { name, value } = declaration;

    if (!name.startsWith('--')) {
      throw new Error(`Not a CSS custom property: ${name}`);
    }

    const layerId = layerForToken(name);
    if (!layerId) {
      throw new Error(`Unknown token prefix: ${name}`);
    }

    const { theme } = parseSelector(declaration.selector, name);
    const mode = modeFor(layerId, theme, declaration.atrules, name);

    records.push({
      name,
      value,
      layer: layerId,
      mode,
      group: groupFor(layerId, name),
      order: records.length,
    });
  }

  // --- duplicate declarations -------------------------------------------
  const seen = new Map();
  for (const record of records) {
    const key = `${record.name}|${record.mode}`;
    if (seen.has(key)) {
      throw new Error(`Duplicate declaration for ${record.name} (${record.mode})`);
    }
    seen.set(key, record);
  }

  // --- token table ------------------------------------------------------
  const tokens = new Map();
  for (const record of records) {
    if (!tokens.has(record.name)) {
      tokens.set(record.name, {
        name: record.name,
        layer: record.layer,
        group: record.group,
        order: tokens.size,
        modes: {},
        references: [],
      });
    }

    const token = tokens.get(record.name);
    if (token.layer !== record.layer) {
      throw new Error(`Token ${record.name} is defined in more than one layer`);
    }
    if (token.group !== record.group) {
      throw new Error(`Token ${record.name} is defined in more than one group`);
    }
    token.modes[record.mode] = record.value;
  }

  // --- required base modes ---------------------------------------------
  for (const token of tokens.values()) {
    const baseMode = BASE_MODE[token.layer];
    if (token.modes[baseMode] === undefined) {
      throw new Error(`Missing ${baseMode} value for ${token.name}`);
    }
  }

  // --- references -------------------------------------------------------
  const refPattern = /var\(\s*(--[\w-]+)/g;
  for (const token of tokens.values()) {
    const refs = new Set();

    for (const value of Object.values(token.modes)) {
      let match;
      refPattern.lastIndex = 0;
      while ((match = refPattern.exec(value))) {
        refs.add(match[1]);
      }
    }

    token.references = [...refs].sort();
    for (const ref of token.references) {
      if (!tokens.has(ref)) {
        throw new Error(`Unresolved reference ${ref} used by ${token.name}`);
      }
    }
  }

  // --- circular references ---------------------------------------------
  const visitState = new Map();

  function visit(name, stack) {
    const state = visitState.get(name) || 0;
    if (state === 2) return;
    if (state === 1) {
      throw new Error(`Circular reference: ${stack.concat(name).join(' -> ')}`);
    }

    visitState.set(name, 1);
    for (const ref of tokens.get(name).references) {
      visit(ref, stack.concat(name));
    }
    visitState.set(name, 2);
  }

  for (const name of tokens.keys()) {
    visit(name, []);
  }

  // --- group into layer data -------------------------------------------
  const layerData = {};

  for (const layerId of LAYER_ORDER) {
    const def = LAYERS[layerId];
    const layerTokens = [...tokens.values()].filter((token) => token.layer === layerId);
    const groups = orderedGroups(layerId, new Set(layerTokens.map((token) => token.group)));

    const modes = {};
    for (const mode of def.modes) {
      modes[mode] = groups
        .map((groupName) => ({
          name: groupName,
          tokens: layerTokens
            .filter((token) => token.group === groupName && token.modes[mode] !== undefined)
            .sort((a, b) => a.order - b.order),
        }))
        .filter((group) => group.tokens.length > 0);
    }

    layerData[layerId] = {
      def,
      tokens: layerTokens,
      groups,
      modes,
    };
  }

  // --- render -----------------------------------------------------------
  const files = new Map();

  files.set('primitives.css', renderPrimitives(layerData.primitives, sourceName));
  files.set('semantics.css', renderSemantics(layerData.semantics, sourceName));
  files.set('theme.css', renderThemeLike(layerData.theme, sourceName));
  files.set('highcharts.css', renderThemeLike(layerData.highcharts, sourceName));
  files.set('index.css', renderIndex(sourceName));

  const manifest = {
    source: sourceName,
    generatedBy: path.basename(__filename),
    tokenCount: tokens.size,
    valueCount: records.length,
    breakpoints: {
      tabletMaxWidth: BREAKPOINTS.tablet,
      mobileMaxWidth: BREAKPOINTS.mobile,
      unit: 'rem',
    },
    modeSupport: {
      theme: {
        light: ':root, [data-theme="light"]',
        dark: '[data-theme="dark"]',
        system: '@media (prefers-color-scheme: dark)',
      },
      highcharts: {
        light: ':root, [data-theme="light"]',
        dark: '[data-theme="dark"]',
        system: '@media (prefers-color-scheme: dark)',
      },
    },
    layers: LAYER_ORDER.map((layerId) => {
      const data = layerData[layerId];
      return {
        id: layerId,
        collection: data.def.collection,
        file: data.def.file,
        modes: data.def.modes,
        groups: data.groups,
        tokenCount: data.tokens.length,
        valueCount: data.tokens.reduce(
          (total, token) => total + Object.keys(token.modes).length,
          0
        ),
      };
    }),
    tokens: {},
  };

  for (const layerId of LAYER_ORDER) {
    const data = layerData[layerId];

    for (const groupName of data.groups) {
      const groupTokens = data.tokens
        .filter((token) => token.group === groupName)
        .sort((a, b) => a.order - b.order);

      for (const token of groupTokens) {
        manifest.tokens[token.name] = {
          layer: token.layer,
          group: token.group,
          modes: token.modes,
          references: token.references,
        };
      }
    }
  }

  files.set('tokens.json', `${JSON.stringify(manifest, null, 2)}\n`);

  // --- write ------------------------------------------------------------
  fs.mkdirSync(outDir, { recursive: true });

  for (const [fileName, contents] of files) {
    fs.writeFileSync(path.join(outDir, fileName), contents, 'utf8');
  }

  // --- report -----------------------------------------------------------
  console.log(`Source: ${inputPath}`);
  console.log(`Output: ${outDir}`);
  console.log('');

  for (const layerId of LAYER_ORDER) {
    const data = layerData[layerId];
    const valueCount = data.tokens.reduce(
      (total, token) => total + Object.keys(token.modes).length,
      0
    );

    console.log(
      `${layerId.padEnd(12)} ${String(data.tokens.length).padStart(4)} tokens ` +
        `${String(valueCount).padStart(4)} values  -> ${data.def.file}`
    );
  }

  console.log(
    `${'total'.padEnd(12)} ${String(tokens.size).padStart(4)} tokens ` +
      `${String(records.length).padStart(4)} values`
  );
  console.log('');
  console.log(`Wrote: ${[...files.keys()].join(', ')}`);

  return manifest;
}

/* --------------------------------------------------------------------------
   CLI
   -------------------------------------------------------------------------- */

function printHelp() {
  console.log(`Usage: node build-tokens.js [input.css] [outDir]

Options:
  -i, --input <file>   Source CSS file (default: token.css next to this script)
  -o, --out <dir>      Output directory (default: dist/tokens)
  -h, --help           Show this help

The script classifies every custom property by prefix:
  --primitives-*   -> primitives.css  (default mode)
  --semantics-*    -> semantics.css   (web + tablet/mobile media queries)
  --theme-*        -> theme.css       (light + prefers-color-scheme: dark + explicit data-theme)
  --highcharts-*   -> highcharts.css  (light + prefers-color-scheme: dark + explicit data-theme)

It also writes tokens.json with each token's layer, group, modes and
references.`);
}

function main() {
  const args = process.argv.slice(2);
  const positional = [];
  let input = null;
  let outDir = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === '-h' || arg === '--help') {
      printHelp();
      return;
    }

    if (arg === '-i' || arg === '--input') {
      input = args[i + 1];
      i += 1;
      continue;
    }

    if (arg === '-o' || arg === '--out') {
      outDir = args[i + 1];
      i += 1;
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }

    positional.push(arg);
  }

  const inputPath = path.resolve(input || positional[0] || path.join(__dirname, 'token.css'));
  const outputPath = path.resolve(
    outDir || positional[1] || path.join(__dirname, 'dist', 'tokens')
  );

  if (!fs.existsSync(inputPath)) {
    throw new Error(`Input file not found: ${inputPath}`);
  }

  build(inputPath, outputPath);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { build, parseStylesheet, collectDeclarations };
