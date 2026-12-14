import { useEffect, useSyncExternalStore } from 'react';
import type { ArtworkColor } from './artworkColor';

let currentPageTint: ArtworkColor | null = null;
let activeTintOwner: symbol | null = null;
const tintListeners = new Set<() => void>();

function setActiveTint(color: ArtworkColor | null) {
  currentPageTint = color;
  for (const listener of tintListeners) listener();
}

/** Subscribes to the active page tint colour (`--page-tint` / `data-tint`). */
export function useCurrentPageTint(): ArtworkColor | null {
  return useSyncExternalStore(
    (onChange) => {
      tintListeners.add(onChange);
      return () => tintListeners.delete(onChange);
    },
    () => currentPageTint,
    () => null,
  );
}

/** Reactive check whether the app's resolved theme (`data-theme`) is dark. */
export function useIsDarkTheme(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const observer = new MutationObserver(onChange);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      return () => observer.disconnect();
    },
    () => document.documentElement.dataset.theme === 'dark',
    () => false,
  );
}

/**
 * Tints the whole scrolling page with the artwork's colour while a detail
 * page is open, as Apple's album and playlist pages do (report §3,
 * `has-theme-override`). The text colours that sit on it are switched in
 * tokens.css by `data-tint`.
 */
/** Scales a #rrggbb colour's channels, to keep a bright artwork tint from lighting up a dark page. */
function darken(hex: string, factor: number): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const channels = match?.[1];
  if (!channels) return hex;
  const value = Number.parseInt(channels, 16);
  const channel = (shift: number) => Math.round(((value >> shift) & 0xff) * factor);
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')}`;
}

export function usePageTint(color: ArtworkColor | null) {
  const isDark = useIsDarkTheme();
  useEffect(() => {
    const page = document.getElementById('scrollable-page');
    if (!page || !color) return;
    const owner = Symbol('page-tint');
    activeTintOwner = owner;
    // In the dark theme a light artwork colour would turn the whole page
    // bright: keep it as a hint and switch the text to the on-dark colours.
    const keepDark = isDark && !color.dark;
    page.style.setProperty('--page-tint', keepDark ? darken(color.background, 0.35) : color.background);
    page.dataset.tint = color.dark || isDark ? 'dark' : 'light';
    setActiveTint(color);
    return () => {
      if (activeTintOwner !== owner) return;
      activeTintOwner = null;
      page.style.removeProperty('--page-tint');
      delete page.dataset.tint;
      setActiveTint(null);
    };
  }, [color, isDark]);
}

/**
 * Tints navigation icons across chrome (`Sidebar`, `MobileTopBar`) with the
 * current artist's colour while an artist page is open, leaving labels untouched.
 */
export function useArtistIconColor(color: string | null) {
  useEffect(() => {
    const root = document.documentElement;
    if (!color) return;
    root.style.setProperty('--artist-icon', color);
    return () => {
      root.style.removeProperty('--artist-icon');
    };
  }, [color]);
}
