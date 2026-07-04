# Design System: PhotoMap — Travel Photo Memory Map

## 1. Visual Theme & Atmosphere

A restrained, gallery-airy interface with confident asymmetric layouts and fluid spring-physics motion. The atmosphere is warm yet editorial — like a well-designed travel journal spread across an interactive map. Dark canvas provides cinematic contrast for photo content, letting images breathe as the hero elements. Density is low (3/10) to keep focus on the map and photos. Variance is high (7/10) with intentional asymmetry. Motion is fluid (6/10) with spring-based transitions.

## 2. Color Palette & Roles

- **Deep Space** (#0F0F12) — Primary background, full-screen canvas
- **Surface Card** (#1A1A23) — Card and container fill, elevated surfaces
- **Soft White** (#F1F0EC) — Primary text, high-contrast readability
- **Warm Stone** (#8B8B8B) — Secondary text, metadata, timestamps
- **Subtle Border** (rgba(241,240,236,0.08)) — Card borders, 1px structural lines
- **Amber Glow** (#E8A84C) — Single accent for CTAs, active states, focus rings, route lines
- **Day Colors** — Cycled for per-day markers: #E8A84C, #6BBF8A, #6B9FBF, #BF8BBF, #BF6B6B

## 3. Typography Rules

- **Display/Headlines:** Satoshi — Track-tight (-0.02em), controlled scale (clamp(1.25rem, 3vw, 2rem)), weight-driven hierarchy (700 for dates, 500 for titles)
- **Body:** Satoshi — Relaxed leading (1.6), 65ch max-width, Warm Stone (#8B8B8B) for secondary info
- **Mono:** JetBrains Mono — For GPS coordinates, timestamps, metadata
- **Banned:** Inter, generic system fonts. Serif fonts banned entirely (dashboard context).

## 4. Component Stylings

- **Map Container:** Full-viewport canvas. No borders, no shadows — map edge bleeds to background.
- **Photo Markers:** Custom circular thumbnails (48px), elevated with subtle ring shadow. Active state scales to 56px with spring animation.
- **Popup Cards:** Dark surface (#1A1A23) with generous rounded corners (1rem). Image fills top, metadata below. No close button — click outside to dismiss.
- **Date Switcher:** Horizontal scrollable pills. Active pill: Amber Glow fill, Soft White text. Inactive: transparent, Subtle Border. Spring scale transition on select.
- **Timeline Panel:** Left-aligned, max-width 380px, sticky. Photo thumbnails in vertical list with date headers. Active photo has Amber Glow left border indicator.
- **Buttons:** Flat, no outer glow. Tactile -1px translate on active. Amber Glow fill for primary, ghost/outline for secondary.
- **Loaders:** Skeletal shimmer matching exact layout dimensions. No circular spinners.
- **Empty States:** "No photos found" — composed composition with map pin icon and brief instruction text.

## 5. Layout Principles

- **Desktop:** Map fills full viewport. Timeline panel overlays left side (380px, semi-transparent backdrop blur). Date switcher floats top-center.
- **Mobile (< 768px):** Timeline panel collapses to bottom sheet. Date switcher moves to top-left. Map remains full-width.
- **No overlapping elements** — every element occupies its own clear spatial zone.
- **CSS Grid** for timeline layout. Max-width containment for content panels.
- **Full-height sections** use `min-h-[100dvh]` — never `h-screen`.
- **Touch targets:** All interactive elements minimum 44px tap target.

## 6. Motion & Interaction

- **Spring Physics default:** `stiffness: 100, damping: 20` — premium, weighty feel. No linear easing.
- **Marker Reveal:** Staggered cascade on load — markers appear one by one in time order with 80ms delay between each.
- **Route Line Draw:** Animated dash-offset stroke revealing the path progressively.
- **Popup Transition:** Scale + fade (0.95 → 1, opacity 0 → 1), 300ms spring.
- **Date Switcher:** Horizontal scroll snap with spring deceleration.
- **Map Focus:** Smooth flyTo animation when switching dates (duration: 1.5s).
- **Performance:** Animate exclusively via `transform` and `opacity`. Never animate `top`, `left`, `width`, `height`.

## 7. Anti-Patterns (Banned)

- No emojis anywhere
- No Inter font
- No pure black (#000000)
- No neon/outer glow shadows
- No oversaturated accents
- No custom mouse cursors
- No overlapping elements — clean spatial separation always
- No 3-column equal card layouts
- No generic names or placeholder text
- No fake data or statistics
- No AI copywriting clichés ("Elevate", "Seamless", "Unleash", "Next-Gen")
- No "Scroll to explore" or bouncing chevrons
- No centered Hero layouts
- No circular spinners — skeletal loaders only
- No floating label inputs
