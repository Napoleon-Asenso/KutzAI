# Design System Rule

Applies to every page, component, chart, and responsive layout in fluxAi.

Read `AGENTS.md` and `docs/fluxAi-PRD.md` before using this file. If a rule here conflicts with either, stop and ask.

Every rule below passes one test: if the agent breaks it and the feature still runs, the task failed.

## 1. Design system source files

The confirmed design system source in this repo is:

- `token.css`
- `build-tokens.js`
- `dist/tokens/primitives.css`
- `dist/tokens/semantics.css`
- `dist/tokens/theme.css`
- `dist/tokens/highcharts.css`
- `dist/tokens/index.css`
- `dist/tokens/tokens.json`

Rules:

- `token.css` is the source of truth for design tokens.
- `build-tokens.js` generates the files under `dist/tokens/`.
- Import `dist/tokens/index.css` once, before application styles.
- Never edit a file under `dist/tokens/` by hand. Edit `token.css` and run `node build-tokens.js`.
- Never add a second token system, palette, typography scale, theme provider, or generated token folder.
- Before building a new component, search `src/components/ui/` and the current app component tree for an existing UI primitive. Use it. If the search finds none, stop and ask.

## 2. Use the existing tokens

- Use `--theme-*` variables for color roles.
- Use `--semantics-typography-*` variables for font family, size, line height, weight, and letter spacing.
- Use `--semantics-spacing-*` variables for spacing.
- Use `--semantics-shape-corner-*` variables for border radius.
- Use `--semantics-elevation-*` variables for shadows.
- Use `--semantics-layout-*` variables for grid and adaptive layout. Use the breakpoint values documented in `token.css` for media queries, since CSS variables cannot be used in media query conditions.
- Use `--semantics-state-*` variables for focus, hover, pressed, and disabled states.
- Use `dist/tokens/highcharts.css` for chart colors and styling.
- Do not use `--primitives-*` variables directly in feature UI unless an existing primitive already does. Use the semantic or theme token.
- Do not hardcode hex colors, rgb values, font families, font sizes, spacing, radii, shadows, or breakpoints.
- If a needed token does not exist, stop and ask. Do not invent a value.

## 3. Components and primitives

- Before adding a component, search the repo for an existing UI primitive. Use it.
- Do not add a component library, icon library, CSS framework, or styling system without approval.
- Do not create a parallel button, input, modal, menu, tooltip, table, or card when an existing primitive covers the need.
- Keep component variants in the existing primitive. Do not fork a primitive for one screen.
- Use semantic HTML inside primitives. Preserve keyboard behavior, labels, focus, and disabled states.
- Do not use inline styles for tokenized properties. Use the project's existing styling pattern. If the project has not established one, stop and ask before adding a new styling system.
- Do not override token values inside a component. If the design needs a new token, change the token source and regenerate.
- Use the existing primitive directory and public exports. Do not create a second primitive library beside `src/components/ui/`.

## 4. Theme and responsiveness

- Support the existing light and dark themes through `--theme-*` variables. Do not create a separate dark palette.
- Use the existing layout modes: mobile below 600px, tablet from 600px to 1199.98px, and web from 1200px up.
- Use the existing grid and adaptive layout tokens. Do not invent a new grid.
- Test every changed view at mobile, tablet, and web widths.
- Preserve focus indicators. Do not remove outlines without a visible replacement that uses the focus tokens.

## 5. Accessibility and content

- Use semantic HTML, labels, alt text, and accessible names.
- Meet WCAG 2.1 AA for core flows where the PRD requires it. Do not claim AA without checks.
- Keep contrast at or above AA using the theme color roles.
- Do not use color alone to communicate status. Pair color with text or an icon.
- Keep the UI in English. Do not add a language switcher or translated copy in v1.
- Use the existing icon set if one exists. Do not add a second icon library without approval. If no icon set exists, stop and ask.
- Do not use decorative motion that blocks input, hides focus, or ignores reduced-motion preferences.
