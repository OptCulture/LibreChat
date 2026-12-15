import { memo, useCallback } from 'react';
import { SquarePen } from 'lucide-react';
import { Button } from '@librechat/client';
import type { MouseEvent } from 'react';
import { useShortcutAriaKey } from '~/hooks/useKeyboardShortcuts';
import useNewChat from '~/hooks/Conversations/useNewChat';
import { useLocalize } from '~/hooks';

export const NEW_CHAT_ROW_TEST_ID = 'sidebar-new-chat-button';

/**
 * The labelled New Chat entry `interface.customSidebar.showNewChatAtTop` places above the
 * chat history sections. It starts the conversation the rail's icon does, through the same
 * hook, so the default model spec or agent is chosen the same way.
 */
function NewChatRow({ toggleNav }: { toggleNav: (afterSlide?: () => void) => void }) {
  const localize = useLocalize();
  const ariaKey = useShortcutAriaKey('newChat');
  const { startNewChat } = useNewChat();

  /** Rides `toggleNav`'s `afterSlide` so the mobile drawer starts sliding before the reset
   *  commits; a modified click still opens `/c/new` in a new tab. */
  const handleClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      event.preventDefault();
      toggleNav(startNewChat);
    },
    [toggleNav, startNewChat],
  );

  return (
    <div className="flex flex-col px-3 pt-3 text-sm">
      <Button asChild variant="section-action" size="sm" className="flex w-full justify-start">
        <a
          href="/c/new"
          data-testid={NEW_CHAT_ROW_TEST_ID}
          aria-keyshortcuts={ariaKey}
          onClick={handleClick}
        >
          <SquarePen className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{localize('com_ui_new_chat')}</span>
        </a>
      </Button>
    </div>
  );
}

export default memo(NewChatRow);
