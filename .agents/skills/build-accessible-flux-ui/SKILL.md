---
name: build-accessible-flux-ui
description: Builds accessible fluxAi Next.js App Router views and controls in TypeScript using the existing token.css design system and UI primitives. Use when creating or changing pages, forms, dialogs, navigation, tables, focus states, error states, or client interactions.
compatibility: Designed for Antigravity with Next.js App Router, TypeScript, React Server Components, and the existing token.css design system. Tailwind is used only if it is already configured.
metadata:
  version: "1.0"
  owner: fluxAi
---

# Build Accessible fluxAi UI

## Read first

- `AGENTS.md` sections 4.3 and 5.2.
- `docs/fluxAi-PRD.md` FR-160 and the core flows in section 5.
- `.agents/rules/design-system-rule.md`
- `.agents/rules/coding-standards.md`
- `token.css`
- `dist/tokens/index.css`
- `dist/tokens/theme.css`
- `dist/tokens/semantics.css`
- `dist/tokens/tokens.json`

Search `src/components/ui/` and the current app component tree for an existing primitive before creating a component. If no primitive exists, stop and ask. Do not invent a component library.

## Workflow

1. Inspect the existing page, component, and primitive.
2. Decide whether the view can stay a Server Component.
3. Add `"use client"` only to the smallest interactive leaf.
4. Use existing tokens for color, type, spacing, radius, elevation, and layout.
5. Use semantic HTML and the existing primitive.
6. Add labels, focus states, keyboard behavior, and error attributes.
7. Add loading, empty, error, and unauthorized states.
8. Test at mobile, tablet, and web widths.
9. Test keyboard navigation and screen-reader names.
10. Report the views changed and the accessibility checks.

## Hard rules

- ALWAYS use the existing design tokens from `token.css` through `dist/tokens/index.css`.
- ALWAYS use `--theme-*` for color roles.
- ALWAYS support the existing light and dark themes through `--theme-*` tokens. NEVER create a separate dark palette.
- ALWAYS use `--semantics-typography-*` for type.
- ALWAYS use `--semantics-spacing-*` for spacing.
- ALWAYS use `--semantics-shape-corner-*` for radii.
- ALWAYS use `--semantics-elevation-*` for shadows.
- ALWAYS use `--semantics-layout-*` for grid and adaptive layout.
- ALWAYS use the breakpoint values documented in `token.css` for media queries.
- ALWAYS use existing UI primitives from `src/components/ui/`.
- ALWAYS use React Server Components by default.
- ALWAYS add `"use client"` only at the smallest interactive leaf.
- ALWAYS use semantic HTML for buttons, links, forms, headings, lists, and tables.
- ALWAYS give every form control a visible label and an accessible name.
- ALWAYS set `aria-invalid` and `aria-describedby` when a field has an error.
- ALWAYS keep error text next to the field and in the accessibility tree.
- ALWAYS use `role="dialog"` and `aria-modal="true"` for modal dialogs.
- ALWAYS label a dialog with `aria-labelledby` or `aria-label`.
- ALWAYS move focus into a dialog, trap focus, close on Escape, and restore focus to the trigger.
- ALWAYS provide visible focus states with the focus tokens.
- ALWAYS support keyboard navigation for menus, tabs, dialogs, and tables.
- ALWAYS use `next/link` for internal navigation.
- ALWAYS mark the current navigation item with `aria-current="page"`.
- ALWAYS show loading, empty, error, and unauthorized states.
- ALWAYS pair status color with text or an icon.
- ALWAYS use `alt` text for meaningful images and empty alt text for decorative images.
- ALWAYS test mobile, tablet, and web widths.
- ALWAYS test the changed flow in the latest two versions of Chrome, Safari, Firefox, and Edge.
- ALWAYS test with keyboard only.
- ALWAYS test contrast with the theme tokens.
- ALWAYS respect `prefers-reduced-motion` and avoid motion that blocks input or hides focus.
- ALWAYS keep the UI in English.
- ALWAYS use the existing icon set if one exists.
- NEVER hardcode a color, font, size, spacing value, radius, shadow, or breakpoint.
- NEVER add a second palette, typography scale, theme provider, or token system.
- NEVER add a component library, icon library, or CSS framework without approval.
- NEVER create a parallel button, input, modal, menu, tooltip, table, or card.
- NEVER use `div` or `span` as a button or link.
- NEVER use a placeholder as the only label.
- NEVER remove a focus outline without a visible replacement.
- NEVER use color alone to communicate status.
- NEVER use inline styles for tokenized properties.
- NEVER override token values inside a component.
- NEVER edit `dist/tokens/*` by hand. Edit `token.css` and run `node build-tokens.js`.
- NEVER place `"use client"` on a layout or a whole route.
- NEVER fetch initial page data in `useEffect` when a Server Component can fetch it.
- NEVER use a full page reload for an internal route.
- NEVER claim WCAG 2.1 AA without checks.
- NEVER add non-English UI or a language switcher in v1.
- NEVER add decorative motion that blocks input, hides focus, or ignores reduced-motion preferences.

## Tailwind rule

- The repo currently confirms design tokens and CSS, not a Tailwind setup.
- If `package.json`, the app config, and existing classes show Tailwind is already configured, use Tailwind utility classes with the existing CSS variables and primitives.
- If Tailwind is not configured, do not add it without approval. Follow the existing CSS and token pattern.

## Form pattern

Use this shape:

```tsx
<label htmlFor="project-title">Project title</label>
<input
  id="project-title"
  name="title"
  aria-invalid={Boolean(error)}
  aria-describedby={error ? "project-title-error" : undefined}
/>
{error ? <p id="project-title-error">{error}</p> : null}
```

Do not use a placeholder as the only label. Do not hide the error text from assistive technology.

## Dialog pattern

- Use `role="dialog"` and `aria-modal="true"`.
- Label the dialog.
- Move focus into the dialog.
- Trap focus.
- Close on Escape.
- Restore focus to the trigger.
- Prevent background scroll.
- Do not close on backdrop click unless the product design says so.

## Navigation pattern

- Use `next/link` for internal routes.
- Use `usePathname` for current state.
- Set `aria-current="page"` on the active item.
- Keep keyboard order logical.
- Keep the skip link and main landmark.
- Do not use a full page reload.

## Stop conditions

- Stop if a needed token is missing.
- Stop if no existing primitive covers the interaction.
- Stop if a dialog or menu would trap focus without Escape.
- Stop if a form cannot expose its error to assistive technology.
- Stop if a task asks for a new palette, font, or component library.
- Stop if a task asks to add Tailwind when it is not configured.

## Done when

- The view uses existing tokens and primitives.
- Keyboard and focus behavior works.
- Form errors are announced.
- Dialog semantics are correct.
- Mobile, tablet, and web layouts are checked.
- The final report lists accessibility checks and any unverified browser path.
