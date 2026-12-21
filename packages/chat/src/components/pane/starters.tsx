import { cn } from '@librechat/client';
import { Constants } from 'librechat-data-provider';
import { ChartColumn, Sparkles, SquarePen, TrendingUp, Users } from 'lucide-react';
import type { CSSProperties, ReactElement } from 'react';
import type { LucideIcon } from 'lucide-react';

export type ChatStartersProps = {
  /** The suggested first messages; only the first `MAX_CONVO_STARTERS` are offered. */
  starters: string[];
  /** Sends the chosen suggestion. */
  onSelect: (text: string) => void;
  className?: string;
};

export type ParsedStarter = {
  /** Short category shown on the card, written as a leading `[Tag]` in the starter. */
  tag?: string;
  /** What is sent when the card is chosen. */
  text: string;
};

/** A leading `[Tag] ` labels the card; it is never part of the message sent. */
const TAG_PATTERN = /^\s*\[([^\]\n]{1,40})\]\s+(\S[\s\S]*)$/;

export function parseStarter(starter: string): ParsedStarter {
  const match = TAG_PATTERN.exec(starter);
  if (!match) {
    return { text: starter };
  }
  return { tag: match[1].trim(), text: match[2].trim() };
}

/** The card's icon follows what its tag is about; tags that match nothing get the sparkle. */
const TAG_ICONS: ReadonlyArray<[RegExp, LucideIcon]> = [
  [/audit|performance|trend|growth/i, TrendingUp],
  [/audience|insight|segment|customer/i, Users],
  [/summary|report|dashboard|metric|analytic/i, ChartColumn],
  [/creat|brief|draft|write|campaign/i, SquarePen],
];

export function iconForTag(tag: string): LucideIcon {
  return TAG_ICONS.find(([pattern]) => pattern.test(tag))?.[1] ?? Sparkles;
}

/**
 * The suggested first messages on the welcome screen, as cards: three in a row, or two columns
 * for any other count. A starter may begin with a `[Tag]`, shown as a label with a matching icon;
 * the rest is sent as written.
 */
export default function ChatStarters({
  starters,
  onSelect,
  className,
}: ChatStartersProps): ReactElement | null {
  const shown = starters.slice(0, Constants.MAX_CONVO_STARTERS);
  if (shown.length === 0) {
    return null;
  }

  return (
    <div
      className={cn(
        'grid w-full grid-cols-1 gap-3 sm:gap-6',
        shown.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
        className,
      )}
    >
      {shown.map((starter, index) => {
        const { tag, text } = parseStarter(starter);
        const Icon = tag ? iconForTag(tag) : null;
        return (
          <button
            key={index}
            type="button"
            onClick={() => onSelect(text)}
            style={{ '--starter-delay': `${index * 75}ms` } as CSSProperties}
            className="animate-starter-in border-brand-purple/25 bg-surface-card text-text-primary hover:border-brand-purple/60 hover:bg-surface-card-hover focus-visible:ring-ring-primary flex min-w-0 cursor-pointer flex-col items-start rounded-lg border p-4 text-start transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none motion-reduce:animate-none"
          >
            {tag != null && (
              <span className="mb-[11px] flex w-full items-center justify-between gap-3">
                <span className="bg-brand-purple/10 text-brand-purple truncate rounded-sm px-2 py-0.75 text-xs font-medium">
                  {tag}
                </span>
                {Icon && <Icon className="text-text-muted/80 size-4 shrink-0" aria-hidden="true" />}
              </span>
            )}
            <span className="text-1xs line-clamp-2 leading-5 break-words">{text}</span>
          </button>
        );
      })}
    </div>
  );
}
