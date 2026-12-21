/** Marks the shell for the boot script in `client/index.html`, which reads `?theme=`. */
export const COLOR_MODE_FROM_URL_ATTRIBUTE = 'data-color-mode-from-url';

/**
 * Opts the HTML shell into the colour-mode handoff (`interface.colorModeFromUrl`).
 *
 * The boot script paints the colour mode before any app script or bootstrap
 * global exists, so the answer rides on the `<html>` element it already reads.
 * Like the footer answer, it is the deployment's base configuration: the shell
 * is served before there is a caller whose overrides could be resolved.
 */
export const injectColorModeHandoff = (html: string, enabled?: boolean | null): string => {
  if (enabled !== true) {
    return html;
  }

  /* Only the tag is inspected: the boot script names the attribute it reads. */
  return html.replace(/<html\b[^>]*>/i, (tag) =>
    tag.includes(COLOR_MODE_FROM_URL_ATTRIBUTE)
      ? tag
      : `<html ${COLOR_MODE_FROM_URL_ATTRIBUTE}${tag.slice('<html'.length)}`,
  );
};

/** Names the colour mode the boot script and ThemeProvider start in when the user stored none. */
export const DEFAULT_COLOR_MODE_ATTRIBUTE = 'data-default-color-mode';

/**
 * Marks the shell with `interface.defaultColorMode`. `system`, the default, leaves
 * the shell untouched so the OS keeps deciding, as before.
 */
export const injectDefaultColorMode = (html: string, mode?: string | null): string => {
  if (mode !== 'light' && mode !== 'dark') {
    return html;
  }

  return html.replace(/<html\b[^>]*>/i, (tag) =>
    tag.includes(DEFAULT_COLOR_MODE_ATTRIBUTE)
      ? tag
      : `<html ${DEFAULT_COLOR_MODE_ATTRIBUTE}="${mode}"${tag.slice('<html'.length)}`,
  );
};
