import { getConfigDefaults } from 'librechat-data-provider';
import type { TStartupConfig } from 'librechat-data-provider';
import { useGetStartupConfig } from '~/data-provider';

const defaultInterface = getConfigDefaults().interface;

/** The selector has nothing to offer when model selection is off and no model specs exist. */
export function isModelSelectorShown(startupConfig?: TStartupConfig | null): boolean {
  const interfaceConfig = startupConfig?.interface ?? defaultInterface;
  const modelSpecs = startupConfig?.modelSpecs?.list ?? [];
  return interfaceConfig.modelSelect !== false || modelSpecs.length > 0;
}

/** `interface.messageAuthor`: a response need not name the conversation's own agent, always
 *  (`whenSelected`) or while a shown selector already names it (`whenDifferent`). */
export function useHideSelectedAuthor(): boolean {
  const { data: startupConfig } = useGetStartupConfig();
  const mode = startupConfig?.interface?.messageAuthor;
  return (
    mode === 'whenSelected' || (mode === 'whenDifferent' && isModelSelectorShown(startupConfig))
  );
}
