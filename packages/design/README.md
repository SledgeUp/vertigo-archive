# @vertigo/design

Shared visual system for `packages/web` and `packages/admin`: graphite ground, silver line work,
one cobalt/ice accent, IBM Plex Sans and Mono.

- `tokens.css`: colour, type, space and motion tokens. `base.css`: reset and `v-` primitives
  (buttons, badges, stats, inputs, tables, survey grid, engraving texture, globe labels).
- `@vertigo/design/globe`: the operator globe (three.js). Dotted land from a baked Natural Earth
  mask, graticule, clickable markers with surveyor coordinates and parlay arcs. Load it with
  `next/dynamic({ ssr: false })`. Pauses offscreen, honours reduced motion, has a no-WebGL fallback.
- `placeFor(name, key, isPublic)`: squad placement by city name, stable fallback for others.

Regenerate the land mask with `pnpm --filter @vertigo/design generate:land`.
