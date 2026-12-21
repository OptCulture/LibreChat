import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { render, fireEvent, screen } from '@testing-library/react';

const mockStartNewChat = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/useKeyboardShortcuts', () => ({
  useShortcutAriaKey: () => 'Control+Shift+O',
}));

jest.mock('~/hooks/Conversations/useNewChat', () => ({
  __esModule: true,
  default: () => ({ startNewChat: mockStartNewChat }),
}));

import NewChatRow, { NEW_CHAT_ROW_TEST_ID } from '../NewChatRow';

describe('NewChatRow', () => {
  beforeEach(() => {
    mockStartNewChat.mockClear();
  });

  it('renders a labelled link to a new chat', () => {
    render(<NewChatRow toggleNav={jest.fn()} />);
    const link = screen.getByRole('link', { name: 'com_ui_new_chat' });
    expect(link).toHaveAttribute('href', '/c/new');
    expect(link).toHaveAttribute('data-testid', NEW_CHAT_ROW_TEST_ID);
    expect(link).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+O');
  });

  it('starts the new chat through toggleNav, after the drawer starts closing', () => {
    const toggleNav = jest.fn();
    render(<NewChatRow toggleNav={toggleNav} />);

    fireEvent.click(screen.getByRole('link', { name: 'com_ui_new_chat' }));

    expect(toggleNav).toHaveBeenCalledWith(mockStartNewChat);
    expect(mockStartNewChat).not.toHaveBeenCalled();
    toggleNav.mock.calls[0][0]();
    expect(mockStartNewChat).toHaveBeenCalledTimes(1);
  });

  it('leaves a modified click to the browser so it can open a new tab', () => {
    const toggleNav = jest.fn();
    render(<NewChatRow toggleNav={toggleNav} />);

    const link = screen.getByRole('link', { name: 'com_ui_new_chat' });
    fireEvent.click(link, { ctrlKey: true });
    fireEvent.click(link, { metaKey: true });

    expect(toggleNav).not.toHaveBeenCalled();
    expect(mockStartNewChat).not.toHaveBeenCalled();
  });
});
