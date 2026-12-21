import { ExternalLink } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { useLocalize } from '~/hooks';

/** Reading `window.top` from a cross-origin frame can throw; a throw still means embedded. */
function isEmbedded(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** Shown only when LibreChat runs inside a host app's iframe (e.g. P3), to pop the current
 *  view out into its own tab. */
export default function OpenInNewTab() {
  const localize = useLocalize();

  if (!isEmbedded()) {
    return null;
  }

  const label = localize('com_ui_open_in_new_tab');

  return (
    <TooltipAnchor
      description={label}
      render={
        <a
          href={window.location.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          className="border-border-light text-text-primary rounded-theme-control bg-presentation hover:bg-surface-active-alt inline-flex size-9 shrink-0 items-center justify-center border shadow-xs transition-all ease-in-out"
        >
          <ExternalLink className="icon-md" aria-hidden="true" />
        </a>
      }
    />
  );
}
