import { ContentTypes, request, apiBaseUrl } from 'librechat-data-provider';
import type { Agents, TMessage } from 'librechat-data-provider';

/**
 * The OptCulture MCP only activates a campaign or sends a test message when the call carries a
 * signed `approval`. LibreChat already pauses tool calls for review; when the user approves one
 * of these tools, the backend (`POST /api/p3/approval`) signs that exact payload and the token is
 * added to the call's arguments here, as an `edit` decision. The model never sees the secret.
 */
const GUARDED_TOOLS = ['schedule_email_campaign', 'send_campaign_test', 'send_test_message'];

/** Registered MCP tool names carry a `_mcp_<server>` suffix; match the bare name or that form. */
export function guardedToolName(registeredName: string | undefined): string | undefined {
  if (!registeredName) {
    return undefined;
  }
  return GUARDED_TOOLS.find(
    (tool) => registeredName === tool || registeredName.startsWith(`${tool}_mcp_`),
  );
}

type PendingCall = { name: string; args: Record<string, unknown> };

function parseArgs(args: unknown): Record<string, unknown> | undefined {
  if (typeof args === 'string') {
    try {
      const parsed = JSON.parse(args) as unknown;
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : undefined;
    } catch {
      return undefined;
    }
  }
  return typeof args === 'object' && args !== null && !Array.isArray(args)
    ? (args as Record<string, unknown>)
    : undefined;
}

/** Tool calls on screen, by id, with the arguments the model proposed. */
export function collectToolCalls(messages: TMessage[] | undefined): Map<string, PendingCall> {
  const calls = new Map<string, PendingCall>();
  for (const message of messages ?? []) {
    for (const part of message.content ?? []) {
      if (part.type !== ContentTypes.TOOL_CALL) {
        continue;
      }
      const call = (part as { tool_call?: Agents.ToolCall }).tool_call;
      const args = parseArgs(call?.args);
      if (call?.id && call.name && args) {
        calls.set(call.id, { name: call.name, args });
      }
    }
  }
  return calls;
}

async function mint(tool: string, payload: Record<string, unknown>): Promise<string> {
  const response = (await request.post(`${apiBaseUrl()}/api/p3/approval`, { tool, payload })) as {
    approval?: string;
  };
  if (!response?.approval) {
    throw new Error('no approval returned');
  }
  return response.approval;
}

/**
 * Turns the user's approve (or edit) of a guarded tool into an `edit` that carries the signed
 * approval. Anything else, and any failure to sign, is left unchanged: the MCP then refuses the
 * call and says so, which is the safe outcome.
 */
export async function attachP3Approvals<T extends { decisions: Agents.ToolApprovalResolution[] }>(
  body: T,
  messages: TMessage[] | undefined,
  sign: typeof mint = mint,
): Promise<T> {
  const calls = collectToolCalls(messages);
  const decisions = await Promise.all(
    body.decisions.map(async (decision): Promise<Agents.ToolApprovalResolution> => {
      if (decision.decision !== 'approve' && decision.decision !== 'edit') {
        return decision;
      }
      const call = calls.get(decision.tool_call_id);
      const tool = guardedToolName(call?.name);
      if (!call || !tool) {
        return decision;
      }
      const reviewed =
        decision.decision === 'edit' && decision.editedArguments
          ? (decision.editedArguments as Record<string, unknown>)
          : call.args;
      try {
        const approval = await sign(tool, reviewed);
        return {
          tool_call_id: decision.tool_call_id,
          decision: 'edit',
          editedArguments: { ...reviewed, approval },
        } as Agents.ToolApprovalResolution;
      } catch (error) {
        console.warn(
          '[p3Approval] Could not sign the approval; sending the decision unchanged',
          error,
        );
        return decision;
      }
    }),
  );
  return { ...body, decisions };
}
