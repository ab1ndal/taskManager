// A fixed height, because WebKit ignores min-height on a select.
export const field =
  "h-11 w-full min-w-0 rounded-sm border border-(--color-border) bg-(--color-bg) px-3 text-base sm:text-sm font-normal text-(--color-text-primary)";
export const label = "flex flex-col gap-1 text-xs font-semibold text-(--color-text-secondary)";
export const primaryButton =
  "inline-flex items-center justify-center min-h-11 rounded-sm bg-(--color-accent) px-4 text-sm font-semibold text-(--color-text-on-accent) hover:bg-(--color-accent-hover) disabled:opacity-50 disabled:pointer-events-none transition-colors duration-150";
export const quietButton =
  "inline-flex items-center justify-center min-h-11 rounded-sm px-3 text-sm font-semibold text-(--color-text-secondary) hover:text-(--color-text-primary) disabled:opacity-50 disabled:pointer-events-none transition-colors duration-150";
export const dialogBox =
  "m-auto w-full max-w-2xl max-h-[92dvh] overflow-y-auto overscroll-contain rounded-lg border border-(--color-border) bg-(--color-surface) p-4 sm:p-6 text-(--color-text-primary) shadow-xl backdrop:bg-(--color-scrim) max-sm:mb-0 max-sm:max-w-full max-sm:rounded-b-none max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]";
/** Date, amount, category, description, card, more. The heading and the rows share it, so they line up. */
export const columns = "grid grid-cols-[4rem_6.5rem_11rem_minmax(0,1fr)_7rem_2.75rem] items-center gap-x-1";
export const iconButton =
  "grid size-11 place-items-center rounded-sm hover:bg-current/10 transition-colors duration-150";
