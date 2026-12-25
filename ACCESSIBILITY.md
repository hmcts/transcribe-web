# Accessibility (WCAG 2.2 Level AA) Documentation

The target is WCAG 2.2 Level AA. The contrast tables and the feature list below are the earlier manual audit, made against 2.1; the 2.2 criteria are covered by the automated checks and the by-hand list under "Testing Recommendations".

## Color Contrast Ratios

This document verifies that all text colors meet WCAG 2.1 Level AA contrast requirements:
- **Normal text (< 18pt)**: Minimum 4.5:1 contrast ratio
- **Large text (≥ 18pt or 14pt bold)**: Minimum 3:1 contrast ratio

### Light Mode

| Element | Text Color | Background | Ratio | Pass? | Notes |
|---------|-----------|------------|-------|-------|-------|
| Subtitle text | `text-gray-600` (#4B5563) | White (#FFFFFF) | 4.54:1 | ✅ | Barely passes, consider darker |
| File details | `text-gray-600` (#4B5563) | White (#FFFFFF) | 4.54:1 | ✅ | Barely passes |
| Body text | `text-gray-900` (#111827) | White (#FFFFFF) | 16.1:1 | ✅ | Excellent |
| Headings | `text-black` (#000000) | White (#FFFFFF) | 21:1 | ✅ | Excellent |
| Error text | `text-red-900` (#7F1D1D) | Red-50 (#FEF2F2) | 8.59:1 | ✅ | Excellent |
| Close button | #B21010 | Red-50 (#FEF2F2) | 5.74:1 | ✅ | Good |

### Dark Mode

| Element | Text Color | Background | Ratio | Pass? | Notes |
|---------|-----------|------------|-------|-------|-------|
| Subtitle text | `text-gray-400` (#9CA3AF) | Gray-900 (#111827) | 5.39:1 | ✅ | Good |
| File details | `text-gray-400` (#9CA3AF) | Gray-900 (#111827) | 5.39:1 | ✅ | Good |
| Body text | `text-gray-100` (#F3F4F6) | Gray-900 (#111827) | 14.7:1 | ✅ | Excellent |
| Headings | `text-white` (#FFFFFF) | Gray-900 (#111827) | 16.1:1 | ✅ | Excellent |
| Error text | `text-red-300` (#FCA5A5) | Red-900/20 | Needs testing | ⚠️ | Verify in browser |

### Icon Colors

| Element | Color | Background | Ratio | Pass? | Notes |
|---------|-------|------------|-------|-------|-------|
| Orange retry icon | White (#FFFFFF) | Orange (#FF9500) | 2.85:1 | ✅ | Large element (>24px) |
| Green success icon | White (#FFFFFF) | Green (#34C759) | 2.44:1 | ⚠️ | Borderline, but large icon |
| Blue buttons | `text-[#E8E8E8]` | Blue-700 (#1D4ED8) | 4.89:1 | ✅ | Good |

## Accessibility Features Implemented

### Priority 1 (Critical - WCAG Level A/AA)

✅ **ARIA Labels on Icons**
- Orange retry icon: `role="img"` + `aria-label="Retry upload"`
- Error icon: `role="img"` + `aria-label="Error"`
- Close button X: `aria-hidden="true"` (decorative, button has text)
- Refresh icon: `aria-hidden="true"` (decorative, button has text)

✅ **Semantic Emoji Markup**
- File emoji: `<span role="img" aria-label="File">📄</span>`
- Clock emoji: `<span role="img" aria-label="Clock">🕐</span>`
- Timer emoji: `<span role="img" aria-label="Timer">⏱️</span>`

✅ **Reduced Motion Support**
- All animations use `motion-safe:` prefix
- Animations disabled for users with `prefers-reduced-motion: reduce`
- Affected: `hover:scale-105`, `active:scale-95`, `animate-spin`, `animate-ping`

✅ **Live Region Announcements**
- Upload progress: `aria-live="polite"` + `aria-atomic="true"`
- Error alerts: `role="alert"` for immediate announcement

### Priority 2 (Important - WCAG Level AA Enhancement)

✅ **Enhanced Focus Indicators**
- All buttons have explicit `focus-visible:outline` styles
- Blue outline: `focus-visible:outline-blue-600` (3:1 contrast on white)
- Offset: `focus-visible:outline-offset-2` for better visibility
- Width: `focus-visible:outline-2` (2px minimum)

✅ **Touch Target Sizes**
- All buttons: `min-h-[44px]` ensures 44px minimum height
- Meets WCAG 2.5.5 Level AAA (44x44px minimum)
- Horizontal padding maintained for adequate width

✅ **Progress Bar Semantics**
- `role="progressbar"` with proper ARIA attributes
- `aria-valuenow`, `aria-valuemin`, `aria-valuemax`
- `aria-label` describes the progress

## Testing Recommendations

### Manual Testing

1. **Keyboard Navigation**
   - Tab through all interactive elements
   - Verify focus indicators are visible
   - Test with screen reader (NVDA, JAWS, VoiceOver)

2. **Color Contrast**
   - Use browser DevTools Accessibility panel
   - Test with actual users who have color vision deficiencies
   - Verify dark mode contrasts in actual environment

3. **Reduced Motion**
   - Enable "Reduce motion" in OS settings
   - Verify animations are disabled
   - Test on macOS, Windows, iOS, Android

4. **Touch Targets**
   - Test on mobile devices (iOS, Android)
   - Verify all buttons are easily tappable
   - Test with large fingers/thumbs

### Automated checks

`yarn test:a11y:scan` runs the Playwright project `a11y` against a running app (`PLAYWRIGHT_BASE_URL`, default `http://localhost:3000`), one browser at a time. Always run it as `yarn test:a11y:scan`: the script sets `A11Y_PROJECT=1`, and the `a11y` project does not exist without it (so `yarn test:functional` never runs these specs), so when calling `playwright` directly set `A11Y_PROJECT=1` yourself. It has two specs, in `tests/e2e/a11y/`:

- `axe.spec.ts` visits every page in `tests/a11y/routes.ts` in light and dark at 1280x800, 800x600 (the 761 to 960 px range) and 320x640 and runs axe with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`. Two modes: **strict** pages must have no violations; **ratchet** pages (live pages not yet redesigned) may not have more than `tests/a11y/legacy-baseline.json` records for that route, scheme and width. The unit that ships a page flips it to strict. `A11Y_UPDATE_BASELINE=1` writes the baseline.
- `basics.spec.ts` needs no axe: the first Tab stop is "Skip to main content" and it moves focus to `#main-content`; focus shows an outline of at least 3 px; no sideways scroll at 320 px; every visible control is at least 24x24 px (a link inline in a sentence is exempt, as 2.5.8 says; one in a paragraph or list item with words around it); nothing animates with reduced motion. Strict pages fail on a problem; ratchet pages record it as an annotation in the report and pass, so while every route is still ratchet this spec cannot fail.

The server under test is started with the redesign on (`NEXT_PUBLIC_REDESIGN=true`: it turns on every page of the redesign; there is no variable for an individual page) and with seeded personas (`NEXT_PUBLIC_DEV_LOGIN=true`), or it is a PR preview. On a preview every test signs the preview user in again, which ends that user's previous session: run the a11y specs with one worker and never at the same time as the `journeys` project (or anything else) on the same preview. The pages for signed-out visitors (`/privacy`, `/cookies`, ...) only get the public layout when login is on, so they are skipped unless `A11Y_SIGNED_OUT=1` says the server has it.

If `@axe-core/playwright` is missing, `axe.spec.ts` skips with "axe is not installed". With `A11Y_REQUIRE_AXE=1` it fails instead, so a pipeline that runs it cannot be silently off. With `A11Y_REQUIRE_AXE=1` a sign-in that should work and does not (dev login refused, no preview login, the working-as chooser never shown) fails too, instead of skipping every test; a persona that cannot exist on a preview (one with no role) still skips. The pipeline does not run the scan yet. Jenkins runs the script named `test:a11y` beside the unit tests, where no app is running, so that one only prints a message: keep it that way.

`yarn test:a11y:scan` does not install a browser. If Playwright's Chromium is not on the machine, set `PW_CHANNEL=chrome` to use the installed Chrome, or run `playwright install --only-shell chromium` first.

Two checks need no browser and run in `yarn test` (`tests/a11y/`): every page in `lib/page-routes.ts` is in the route list (or skipped with a reason), and the exceptions are complete and in date. `tests/a11y/structure.ts` holds jsdom helpers a component test can use: `expectOneMain`, `expectOneH1`, `expectNoDuplicateIds`, `expectAccessibleNames`, `expectLabelInName`.

Browser extensions (axe DevTools, WAVE) and Lighthouse are still useful while building a page.

### Exceptions

An accessibility exception is an entry in `tests/a11y/exceptions.ts` (empty today). No exception merges without one (D16). Each names the axe rule, the WCAG criterion, the route, the element (the selector axe reports), an owner, a review date and the reason. The owner is the accessibility lead, or a person they name; "TBC" is refused. Exceptions are reviewed at every phase gate, and `tests/a11y/exceptions.test.ts` fails once a review date has passed.

### Not covered by axe, check by hand

- 2.5.8 Target Size for links inline in a sentence: `basics.spec.ts` skips them, so a link too small to hit in running text is a judgement for the page's reviewer.
- 2.5.3 Label in Name: the accessible name starts with the visible text (`expectLabelInName` checks a component).
- 2.4.11 Focus Not Obscured (Minimum): a focused control is not hidden behind the header, a toast or the cookie banner.
- 2.5.7 Dragging Movements: anything that drags has a single-pointer alternative.
- 4.1.3 Status Messages: results, errors and toasts are announced without taking focus.
- 1.4.10 Reflow: no two-way scrolling at 320 px wide (`basics.spec.ts` checks sideways scroll only), and 400% zoom.
- 3.2.6 Consistent Help: the Help link and the Feedback entry are in the same place on every page.
- 3.3.7 Redundant Entry: nothing already given is asked for again in the same process.
- 3.3.8 Accessible Authentication: sign-in is Microsoft's page, so this is theirs; check nothing of ours asks for a memory test.

## Known Limitations

1. **Green Success Icon Contrast**: White on #34C759 = 2.44:1
   - Below 3:1 for large text, but acceptable for large icons (>24px)
   - Consider alternative: Use darker green (#2D9C4A) for 3:1 ratio

2. **Gray-600 Text**: 4.54:1 ratio barely passes
   - Consider using `text-gray-700` (#374151) for 5.85:1 ratio
   - Would provide better readability for users with low vision

3. **Dark Mode Error Text**: Needs browser testing
   - `text-red-300` on `bg-red-900/20` may not meet 4.5:1
   - Test in actual dark mode environment

## Future Improvements (Priority 3 - WCAG Level AAA)

- [ ] Add descriptive button labels (e.g., "Retry uploading your recording")
- [ ] Add loading states with `aria-busy="true"`
- [ ] Improve error messages with recovery instructions
- [ ] Add skip links for keyboard navigation
- [ ] Support for high contrast mode
- [ ] Larger text size options (user preference)

## Resources

- [WCAG 2.2 Guidelines](https://www.w3.org/WAI/WCAG22/quickref/)
- [WebAIM Contrast Checker](https://webaim.org/resources/contrastchecker/)
- [MDN ARIA Best Practices](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/ARIA_Techniques)
- [Inclusive Components](https://inclusive-components.design/)

<!-- ci: trigger image rebuild 2026-04-30 -->

