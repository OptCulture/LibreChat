import { renderHook } from '@testing-library/react';
import { PermissionTypes, Permissions } from 'librechat-data-provider';
import type { TInterfaceConfig, TEndpointsConfig } from 'librechat-data-provider';

/** Which `PermissionTypes.MCP_SERVERS` permissions the user holds. */
let mockMCPAccess: { use: boolean; create: boolean };
let mockServers: Array<{ serverName: string }>;
const mockUseMCPServerManager = jest.fn(() => ({ availableMCPServers: mockServers }));

/** Grants every permission outside MCP, so the other entries show beside it. */
const mockHasAccess = ({
  permissionType,
  permission,
}: {
  permissionType: PermissionTypes;
  permission: Permissions;
}) => {
  if (permissionType !== PermissionTypes.MCP_SERVERS) {
    return true;
  }
  return permission === Permissions.CREATE ? mockMCPAccess.create : mockMCPAccess.use;
};

jest.mock('~/hooks', () => ({
  useHasAccess: (params: Parameters<typeof mockHasAccess>[0]) => mockHasAccess(params),
  useMCPServerManager: () => mockUseMCPServerManager(),
  useGetAgentsConfig: () => ({ agentsConfig: undefined }),
  useAgentCapabilities: () => ({ skillsEnabled: false }),
}));

jest.mock('~/components/Prompts', () => ({ PromptsAccordion: () => null }));
jest.mock('~/components/Skills', () => ({ SkillsAccordion: () => null }));
jest.mock('~/lib/assets/lazy', () => ({ lazyWithRecovery: () => () => null }));

import useSideNavLinks from '../useSideNavLinks';

const linkIds = (interfaceConfig: Partial<TInterfaceConfig>) => {
  const { result } = renderHook(() =>
    useSideNavLinks({
      keyProvided: true,
      interfaceConfig,
      endpointsConfig: {} as TEndpointsConfig,
      includeHidePanel: false,
    }),
  );
  return result.current.map((link) => link.id);
};

describe('useSideNavLinks MCP Settings entry', () => {
  beforeEach(() => {
    mockMCPAccess = { use: true, create: false };
    mockServers = [{ serverName: 'crm' }];
    mockUseMCPServerManager.mockClear();
  });

  it('shows the entry by default and when showMCPSettings is true', () => {
    expect(linkIds({})).toContain('mcp-builder');
    expect(linkIds({ customSidebar: {} })).toContain('mcp-builder');
    expect(linkIds({ customSidebar: { showMCPSettings: true } })).toContain('mcp-builder');
  });

  it('hides the entry when showMCPSettings is false, even with create access', () => {
    mockMCPAccess = { use: true, create: true };
    expect(linkIds({ customSidebar: { showMCPSettings: false } })).not.toContain('mcp-builder');
  });

  it('keeps the MCP server manager mounted while the entry is hidden', () => {
    linkIds({ customSidebar: { showMCPSettings: false } });
    expect(mockUseMCPServerManager).toHaveBeenCalled();
  });

  it('does not let showMCPSettings: true override the MCP permissions', () => {
    mockMCPAccess = { use: false, create: false };
    expect(linkIds({ customSidebar: { showMCPSettings: true } })).not.toContain('mcp-builder');

    mockMCPAccess = { use: true, create: false };
    mockServers = [];
    expect(linkIds({ customSidebar: { showMCPSettings: true } })).not.toContain('mcp-builder');
  });

  it('leaves the other entries alone', () => {
    const interfaceConfig: Partial<TInterfaceConfig> = { schedules: true };
    const shown = linkIds(interfaceConfig).filter((id) => id !== 'mcp-builder');
    const hidden = linkIds({ ...interfaceConfig, customSidebar: { showMCPSettings: false } });
    expect(shown).toEqual(expect.arrayContaining(['schedules', 'prompts', 'bookmarks']));
    expect(hidden).toEqual(shown);
  });
});
