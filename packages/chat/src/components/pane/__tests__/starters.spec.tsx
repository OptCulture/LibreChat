/**
 * @jest-environment jsdom
 */
import { Constants } from 'librechat-data-provider';
import { fireEvent, render, screen } from '@testing-library/react';
import ChatStarters, { iconForTag, parseStarter } from '../starters';

describe('ChatStarters', () => {
  it('renders nothing without suggestions', () => {
    const { container } = render(<ChatStarters starters={[]} onSelect={jest.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('offers at most the configured number of suggestions, in order', () => {
    const starters = Array.from({ length: Constants.MAX_CONVO_STARTERS + 2 }, (_, i) => `s${i}`);
    render(<ChatStarters starters={starters} onSelect={jest.fn()} />);

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(
      starters.slice(0, Constants.MAX_CONVO_STARTERS),
    );
  });

  it.each([
    [['a', 'b', 'c'], 'sm:grid-cols-3'],
    [['a', 'b'], 'sm:grid-cols-2'],
    [['a', 'b', 'c', 'd'], 'sm:grid-cols-2'],
  ])('lays %p out in %s', (starters, columns) => {
    render(<ChatStarters starters={starters} onSelect={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'a' }).parentElement).toHaveClass(columns);
  });

  it('sends the chosen suggestion as written', () => {
    const onSelect = jest.fn();
    render(<ChatStarters starters={['first', 'second']} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: 'second' }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('second');
  });

  it('staggers the entrance by position', () => {
    render(<ChatStarters starters={['first', 'second']} onSelect={jest.fn()} />);

    expect(
      screen.getByRole('button', { name: 'second' }).style.getPropertyValue('--starter-delay'),
    ).toBe('75ms');
  });

  it('shows a leading [Tag] as the card label and sends only the text', () => {
    const onSelect = jest.fn();
    render(
      <ChatStarters
        starters={['[Performance Audit] Review my recent campaigns.']}
        onSelect={onSelect}
      />,
    );

    const card = screen.getByRole('button');
    expect(screen.getByText('Performance Audit')).toBeInTheDocument();
    expect(screen.getByText('Review my recent campaigns.')).toBeInTheDocument();

    fireEvent.click(card);
    expect(onSelect).toHaveBeenCalledWith('Review my recent campaigns.');
  });
});

describe('parseStarter', () => {
  it('reads a leading tag', () => {
    expect(parseStarter('[Executive Summary]  Show me a dashboard.')).toEqual({
      tag: 'Executive Summary',
      text: 'Show me a dashboard.',
    });
  });

  it('leaves a starter without a leading tag as written', () => {
    for (const text of ['Plain starter', 'Compare [A] and [B]', '[Tag]', '[] Empty tag']) {
      expect(parseStarter(text)).toEqual({ text });
    }
  });
});

describe('iconForTag', () => {
  it('falls back to the sparkle for unknown tags', () => {
    expect(iconForTag('Audience Insights')).not.toBe(iconForTag('Something else'));
    expect(iconForTag('Something else')).toBe(iconForTag('Another'));
  });
});
