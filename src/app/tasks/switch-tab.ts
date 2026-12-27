/**
 * Switches a tab whose content the browser already holds, by changing only the URL. Next keeps
 * useSearchParams in step with pushState, and Back and Forward work as they do for a navigation.
 *
 * Only for a page that loads the same data whatever its tab parameters say. Anything else, such as
 * /settings, must keep a plain Link.
 */
export function switchTab(href: string) {
  window.history.pushState(null, "", href);
  // A Link navigation starts the new content at the top, and pushState leaves scroll alone.
  window.scrollTo(0, 0);
}

/**
 * Props that make a Link switch this way. `onNavigate` fires only for a plain click, so cmd-click
 * and middle click still open the browser's own new tab.
 */
export function instantTabProps(href: string) {
  return {
    prefetch: false,
    onNavigate(event: { preventDefault: () => void }) {
      // Tapping the tab already shown keeps its old meaning, which is to reload the data.
      if (window.location.pathname + window.location.search === href) return;
      event.preventDefault();
      switchTab(href);
    },
  };
}
