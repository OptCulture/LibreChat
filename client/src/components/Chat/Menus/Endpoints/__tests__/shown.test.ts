import type { TStartupConfig } from 'librechat-data-provider';
import { isModelSelectorShown } from '../shown';

const config = (
  ui: Partial<TStartupConfig['interface']>,
  specs: string[] = ['xio'],
): TStartupConfig =>
  ({
    interface: ui,
    modelSpecs: { list: specs.map((name) => ({ name, label: name, preset: {} })) },
  }) as unknown as TStartupConfig;

describe('isModelSelectorShown', () => {
  it('shows the specs when model selection is off', () => {
    expect(isModelSelectorShown(config({ modelSelect: false }))).toBe(true);
  });

  it('hides the selector when specSelector is off and model selection is off', () => {
    expect(isModelSelectorShown(config({ modelSelect: false, specSelector: false }))).toBe(false);
  });

  it('keeps the selector while model selection is on', () => {
    expect(isModelSelectorShown(config({ modelSelect: true, specSelector: false }))).toBe(true);
  });

  it('hides the selector with no specs and model selection off', () => {
    expect(isModelSelectorShown(config({ modelSelect: false }, []))).toBe(false);
  });
});
