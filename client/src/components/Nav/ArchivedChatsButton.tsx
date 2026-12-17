import { useRef, useState } from 'react';
import { Archive } from 'lucide-react';
import { Button, TooltipAnchor } from '@librechat/client';
import { ArchivedChatsModal } from '~/components/Nav/SettingsTabs/General/ArchivedChatsModal';
import { useLocalize } from '~/hooks';

/** Archived Chats as its own sidebar icon, for `interface.customSidebar.showArchived`. */
export default function ArchivedChatsButton({ side = 'right' }: { side?: 'left' | 'right' | 'bottom' }) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const label = localize('com_nav_archived_chats');

  return (
    <>
      <TooltipAnchor
        side={side}
        description={label}
        render={
          <Button
            ref={buttonRef}
            size="icon"
            variant="nav"
            aria-label={label}
            data-testid="nav-archived-chats"
            className="h-9 w-9 shrink-0 rounded-lg"
            onClick={() => setOpen(true)}
          >
            <Archive className="text-text-primary h-5 w-5" aria-hidden="true" />
          </Button>
        }
      />
      {open && <ArchivedChatsModal open={open} onOpenChange={setOpen} triggerRef={buttonRef} />}
    </>
  );
}
