import { attachP3Approvals, collectToolCalls, guardedToolName } from '../p3Approval';

const messages = [
  {
    content: [
      {
        type: 'tool_call',
        tool_call: {
          id: 'c1',
          name: 'schedule_email_campaign_mcp_oc',
          args: '{"campaignName":"x","status":"Active"}',
        },
      },
      { type: 'tool_call', tool_call: { id: 'c2', name: 'list_segments_mcp_oc', args: '{}' } },
    ],
  },
] as never;

describe('p3Approval', () => {
  it('recognises only the guarded tools, bare or with the MCP suffix', () => {
    expect(guardedToolName('schedule_email_campaign')).toBe('schedule_email_campaign');
    expect(guardedToolName('send_campaign_test_mcp_oc')).toBe('send_campaign_test');
    expect(guardedToolName('list_segments_mcp_oc')).toBeUndefined();
    expect(guardedToolName('schedule_email_campaign_extra')).toBeUndefined();
  });

  it('collects tool calls with parsed arguments', () => {
    expect(collectToolCalls(messages).get('c1')?.args).toEqual({
      campaignName: 'x',
      status: 'Active',
    });
  });

  it('signs an approved guarded call and sends it as an edit with the approval', async () => {
    const sign = jest.fn().mockResolvedValue('tok');
    const out = await attachP3Approvals(
      {
        decisions: [
          { tool_call_id: 'c1', decision: 'approve' },
          { tool_call_id: 'c2', decision: 'approve' },
        ],
      },
      messages,
      sign,
    );
    expect(sign).toHaveBeenCalledTimes(1);
    expect(sign).toHaveBeenCalledWith('schedule_email_campaign', {
      campaignName: 'x',
      status: 'Active',
    });
    expect(out.decisions[0]).toEqual({
      tool_call_id: 'c1',
      decision: 'edit',
      editedArguments: { campaignName: 'x', status: 'Active', approval: 'tok' },
    });
    expect(out.decisions[1]).toEqual({ tool_call_id: 'c2', decision: 'approve' });
  });

  it('signs what the user edited, not the model original', async () => {
    const sign = jest.fn().mockResolvedValue('tok');
    await attachP3Approvals(
      {
        decisions: [
          { tool_call_id: 'c1', decision: 'edit', editedArguments: { campaignName: 'y' } },
        ],
      },
      messages,
      sign,
    );
    expect(sign).toHaveBeenCalledWith('schedule_email_campaign', { campaignName: 'y' });
  });

  it('leaves rejections alone and keeps the decision if signing fails', async () => {
    const sign = jest.fn().mockRejectedValue(new Error('503'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const out = await attachP3Approvals(
      {
        decisions: [
          { tool_call_id: 'c1', decision: 'approve' },
          { tool_call_id: 'c1', decision: 'reject' },
        ],
      },
      messages,
      sign,
    );
    expect(out.decisions[0]).toEqual({ tool_call_id: 'c1', decision: 'approve' });
    expect(out.decisions[1]).toEqual({ tool_call_id: 'c1', decision: 'reject' });
    warn.mockRestore();
  });
});
