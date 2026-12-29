# Cadence Design System — White & Sky Blue Editorial Minimalist

Cadence is an iPhone-first daily planner and time-blocking PWA built around calm editorial clarity, Structured-inspired spatial proportions, and tactile mobile ergonomics.

---

## 1. Core Palette

| Token | CSS Variable | Hex | Role |
| :--- | :--- | :--- | :--- |
| **Canvas** | `--bg-canvas` | `#FFFFFF` | Main background, sticky header, and timeline surface |
| **Subtle Surface** | `--bg-subtle` | `#F4F9FD` | Bottom sheets, drawers, quiet grouped rows, input wells |
| **Sky Wash** | `--bg-sky-wash` | `#E8F4FC` | Selected tints, hover states, soft circular icon fills |
| **Sky Primary** | `--sky-primary` | `#38A3E0` | Primary accent, `+` FAB, active day circle, active icons, timeline spine |
| **Sky Deep** | `--sky-deep` | `#1D7CB8` | Accessible sky text, links, active pressed states |
| **Hairline** | `--border-hairline` | `#DCEAF4` | Subtle 1px dividers and dashed empty slots |
| **Ink Primary** | `--ink-primary` | `#10202C` | Titles, primary headings, clock numerals |
| **Ink Secondary** | `--ink-secondary` | `#5B7384` | Durations, dates, metadata |
| **Ink Muted** | `--ink-muted` | `#8AA0B0` | Placeholders, inactive nav items, empty hints |

---

## 2. Muted Task Category Tokens

Each category pairs a crisp accent color with a soft ~13% opacity tonal wash for subtle schedule block fills and icon badges:

| Category / Usage | CSS Variable | Accent Hex | Wash (`~13%`) |
| :--- | :--- | :--- | :--- |
| **Sky** (Default / Work) | `--cat-sky` | `#38A3E0` | `rgba(56, 163, 224, 0.13)` |
| **Indigo** (Deep Work) | `--cat-indigo` | `#5B7CFA` | `rgba(91, 124, 250, 0.13)` |
| **Mint** (Health / Fitness / Recharge) | `--cat-mint` | `#2FA58E` | `rgba(47, 165, 142, 0.13)` |
| **Amber** (Admin / Errands) | `--cat-amber` | `#D6952A` | `rgba(214, 149, 42, 0.13)` |
| **Coral** (Urgent / High Priority / Alert) | `--cat-coral` | `#DF6E6E` | `rgba(223, 110, 110, 0.13)` |
| **Lavender** (Study / Personal) | `--cat-lavender` | `#8673D6` | `rgba(134, 115, 214, 0.13)` |

---

## 3. Typography

- **Font Family:** `Plus Jakarta Sans` (weights 400, 500, 600, 700), loaded via Google Fonts and bound to `--font-sans`.
- **Tabular Numerals:** Apply `font-variant-numeric: tabular-nums` (`.tnum`) to all clock times, dates, day numbers, durations, timers, and counters.
- **iOS Zoom Prevention:** Enforce `font-size: 16px` minimum on all `input`, `textarea`, and `select` elements so iOS Safari never auto-zooms on focus.
- **Tracking & Hierarchy:**
  - Dual-tone header title (`Month` in `#10202C` bold, `Year` in `#38A3E0` bold): `22px`, `letter-spacing: -0.025em`, `line-height: 1.15`.
  - Section labels: `12px`, `font-weight: 600`, `#5B7384`.
  - Body / row titles: `15px`, `font-weight: 500–600`, `#10202C`.

---

## 4. Elevation & Layout Architecture

- **Centered Canvas:** `max-width: 672px` (`42rem`), pure `#FFFFFF` on mobile, framed gently with `#F4F9FD` outer margins on wide desktop viewports.
- **Floating Frosted Bottom Pill + Detached `+` FAB:**
  - Nav pill: `rgba(255, 255, 255, 0.88)` with `backdrop-filter: blur(12px)`, `1px solid #DCEAF4`, `box-shadow: 0 8px 30px rgba(16, 32, 44, 0.08)`.
  - Detached `+` FAB: `56px × 56px` circle in `#38A3E0`, white plus icon, `box-shadow: 0 6px 20px rgba(56, 163, 224, 0.32)`.
  - Bottom scroll clearance: `calc(6.5rem + env(safe-area-inset-bottom))`.

---

## 5. Strict Anti-AI-Slop Rules

1. **NO nested cards inside cards.**
2. **NO borders or drop shadows** around individual tasks, schedule items, habits, or list rows. Elevation is strictly reserved for:
   - The floating bottom navigation pill
   - The circular `+` FAB
   - Open bottom sheets, modals, and reminder toasts
   - Actively dragged or resized timeline elements
3. **NO neon, purple/pink, or multi-stop gradients.** Use flat white and whisper-soft tonal washes only.
4. **NO marketing/greeting banners** ("Good morning!", "Welcome back!"), **NO KPI stat card grids** at the top of views, and **NO pill-badge soup**.
5. **Icons:** Strictly crisp monochrome Lucide icons (`strokeWidth={1.75}`), reserving color for task category circles, active states, and the `+` FAB.
6. **Motion:** Gentle ease-out transitions (`150ms–220ms`), tactile `active:scale-95` on FAB and primary controls, honoring `prefers-reduced-motion: reduce`.
