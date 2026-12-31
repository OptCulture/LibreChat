# Xio Agent Plugins

This directory contains five planning/analysis plugins and one opt-in email
scheduling POC. Each package currently has one focused skill. The skills
use the supplied internal OptCulture MCP catalogue to select tools and describe
what each result can and cannot support. They do not create agents, assign agent
scopes, or configure MCP authorization.

| Agent role | Package and skill | Workflow |
| --- | --- | --- |
| Xio (default) | `xio-core` / `metric-lookup` | Focused KPI lookup; includes a shared tool-purpose and limitation map. |
| Xio Planner | `xio-plan` / `campaign-planner` | Campaign proposal and copy; Phase 1 saves nothing. |
| Xio Sender | `xio-send` / `campaign-scheduler` | Schedule a finalized, authorized one-time email; actual delivery in the test environment. |
| Xio Auditor | `xio-audit-review` / `campaign-audit` | Evidence-backed readiness audit; recommends fixes only. |
| Xio Analyst | `xio-diagnose` / `campaign-post-mortem` | Campaign outcome analysis; separates attribution from incrementality. |
| Xio Briefer | `xio-monitor` / `leadership-weekly-brief` | On-demand brief; does not schedule or send reports. |

Each skill has `SKILL.md`, five scenario cases in `evals/cases.json`, and the
metric skill links to `references/tools.md`, which maps the internal catalogue
by purpose, parameters, interpretation and privacy limits. The required tool
map was provided for review; it is not a live server manifest. The catalogue
footer's total conflicts with its registered/disabled entries, and the external
customer-facing server may expose fewer tools. Runtime schemas and authorization
must be checked against the connected server.

## LibreChat behavior and deployment

The repo's local plugin loader reads immediate child packages and each
`skills/<name>/SKILL.md` at startup. It registers plugin skills as read-only
**deployment skills**. Skills expose a name/description catalog and their body
when selected; they do not attach tools, create agents, set per-agent scope, or
make prose guardrails enforceable. Actual tool access still depends on agent
configuration, user permissions, MCP setup and server-side authorization. The
`allowed-tools` field is intentionally omitted because this checkout treats it
as an additive union with agent tools, not a restriction.

The local loader also collects bundled files under a skill directory, so the
scenario JSON and shared Markdown reference are packaged as skill resources. The
validator checks their shape but is not LibreChat's runtime loader and does not
prove that an agent can retrieve them or pass the scenarios.

Deployment steps, after checking the target image and configuration:

1. Set `DEPLOYMENT_PLUGINS_DIR` to the `xio-plugins/plugin` directory, or mount
   that directory read-only into the API container and set the container path.
   Preserve any other installed plugin directories when choosing the root.
2. Restart the API after changes. Check startup logs and the Skills panel for
   each skill. A plugin package does not assign itself to an agent; enable Skills
   and select the matching skill in each agent's scope.
3. Keep analysis agents scoped to privacy-safe read tools. Give the sending
   agent `campaign-scheduler` and the scheduling connection/tool separately.
   The external MCP service derives the OptCulture account from OAuth identity;
   its tools do not accept the internal catalogue's `user_id` argument. Runtime
   schemas take precedence over the internal tool map. Skill prose does not
   enforce tenant isolation or write permissions.
4. Validate the five evaluation scenarios with representative, non-sensitive
   fixtures and then exercise tool invocation against a test tenant. The offline
   validator checks files only.

The plugins contain no `mcp.json` because Appendix C says the server is defined
once in `librechat.yaml`. They contain no hooks or code. Plugin and skill package
names are not tenant boundaries. Agent Plugins are experimental in the official
documentation; verify the pinned release because docs track current development.

Official docs: [Agent Plugins](https://www.librechat.ai/docs/features/agent_plugins)
and [Skills](https://www.librechat.ai/docs/features/skills). Local implementation
references: `packages/api/src/plugins/skills.ts`,
`packages/api/src/skills/deployment.ts`, `packages/api/src/agents/skills.ts`, and
`packages/api/src/plugins/manifest.ts`.

## Tool mapping highlights and gaps

The tool map identifies registered aggregate readers by job: sales/store KPIs,
loyalty metrics, communication/campaign funnel, customer/segment aggregates,
product performance, e-receipts, flows, executive snapshots, NPS and coupons.
It explicitly excludes customer/member/receipt/contact-level routes from these
skills. Crossed-out legacy and unregistered Metabase names point to documented
replacements and are not callable tools.

The current catalogue does not provide confirmed equivalents for several Xio
requirements: live brand policies/profile; exact audience counting after consent
and suppression; campaign calendar/conflict checks; email authentication, WhatsApp
approval/health, SMS DLT and channel prices; holdout lift and verified incremental
estimates; offer-liability estimation; journey graph/node analysis; `validate_artifact`;
and any Draft tools. The skills label those results **Unavailable** or **Not
verified**. Appendix B is a target catalogue, not evidence those functions are
registered. `get_skill` can supply reference guides but does not register Cube or
other analytics tools; use Cube only if the connected server exposes it and its
tenant/row/cost controls are verified.

The current plugin set is a useful Phase 1 foundation, not the full 48-skill
catalogue in Appendix A. The remaining skills should be added against confirmed
tool contracts, after these core skills and their behavior are reviewed.

## Validate structure

From the repository root:

```bash
python3 xio-plugins/validate.py
```

This checks manifests, skill naming/frontmatter, folder discovery layout,
resource files, unique evaluation case IDs, and the required skill sections.
It does not test live data, model behavior, tenant isolation or tool permissions.

## Local campaign scheduling POC

The local `librechat.yaml` preserves hosted `optculture` analytics and adds
`optculture-scheduling` at `http://localhost:8012/mcp` with
`type: streamable-http`, `requiresOAuth: true`, `oauthPrompt: on_start`, and a
60-second timeout (the outbound scheduling request times out after 30 seconds).
`mcpSettings.allowedAddresses` permits only `localhost:8012` as an additional
private destination; public OAuth endpoints remain reachable. No bearer headers
or credentials belong in this config. The local `.env` selects
`DEPLOYMENT_PLUGINS_DIR=./xio-plugins/plugin`. Both config files are Git-ignored;
carry these settings explicitly to another installation.

The external server is in `/home/tanvikreddy/Desktop/MCP internal/oc-mcp`.
Use its existing `.env` with `P3_APP_URL=https://test.optculture.app`,
`EXTERNAL_MCP_PUBLIC_URL=http://localhost:8012`, `MCP_BIND_HOST=127.0.0.1`,
`MCP_BIND_PORT=8012`, `MCP_ENABLE_CAMPAIGN_SCHEDULE=1` and `MCP_DEV_MODE=0`.
Start with `.venv/bin/python external/server.py` from that repository.

After restarting the LibreChat API:

1. Open the **OptCulture Scheduling POC** connection and complete OAuth with
   the intended test account. Hosted analytics and local scheduling are separate
   connections/environments; do not copy object IDs between them.
2. Refresh/reconnect the MCP tool list and verify `schedule_email_campaign`.
   Enable Skills and select `campaign-scheduler` in the sending agent's scope;
   attach the scheduling tool there, or select the connection in chat. The
   planner can hand off the final proposal to this skill. No custom UI build or
   separate REST login is needed.
3. Supply the existing campaign/template/audience IDs, sender settings, complete
   final HTML and future send time with timezone. The skill reuses an explicit
   send authorization for unchanged final details; a plan approval alone does
   not authorize delivery. Draft saving is not supported by this tool.
4. Treat scheduling as an actual write, including in test. No automatic retry
   is safe after an uncertain result. Check scheduled status in OptCulture
   first; sent-message analytics cannot establish that a schedule is absent.
   HTTP 200 needs an explicit business confirmation in the response.

For Docker, `localhost` resolves inside the API container. Configure an address
reachable by both LibreChat and the OAuth browser, change the MCP bind/public
URL and LibreChat connection URL consistently, and allow the corresponding
`host:8012` under `mcpSettings.allowedAddresses`. Do not disable OAuth or use a
shared token to work around container networking.

The scheduling server's mocked tests exercise discovery and invocation without
sending mail. Public metadata and an unauthenticated 401 can verify transport
and OAuth discovery, but not the logged-in tool list or REST token acceptance.
Live acceptance of MCP-issued OAuth tokens by `/api/campaigns/schedule` remains
unverified until an authorized campaign is scheduled. The POC lacks production
write scopes and granular permission enforcement; the API must enforce object
ownership and permissions. Skill text and MCP annotations do not provide them.

## Automatic MCP login (P3 token)

P3's SSO assertion carries the signed-in user's P3 token (`p3_token` claim). On sign-in LibreChat
stores it server-side per user (cache `p3_mcp_token`, expires with the token) and never sends it to
the browser. Point the **internal** OptCulture MCP at it with the `{{LIBRECHAT_P3_TOKEN}}` header
placeholder in `librechat.yaml`:

```yaml
mcpServers:
  optculture-internal:
    type: streamable-http
    url: http://localhost:<internal-mcp-port>/mcp
    headers:
      Authorization: "Bearer {{LIBRECHAT_P3_TOKEN}}"
```

The internal MCP reads the roles from that token on every call. A user without a stored token gets
an empty bearer and the MCP refuses write tools. Not yet verified: that a long-lived MCP connection
picks up a refreshed token after the user signs in again (reconnect on sign-in if it does not).

## Approve button backend (Draft-only guard)

The MCP only activates a campaign, or sends a test message, when the call carries a signed
`approval`. `POST /api/p3/approval` (logged-in P3 users only, mounted when `P3_SSO_ENABLED`) makes it:

- Body `{ "tool": "schedule_email_campaign" | "send_campaign_test" | "send_test_message", "payload": <exactly what the model sent to the tool> }`.
- Reply `{ "approval": "<token>" }`, valid for that user, tool and payload for 10 minutes, once.
- Set the same random `MCP_APPROVAL_SECRET` here and on the internal MCP. Never expose it to the browser.

The Approve button calls this when the user clicks it, then gives the token to the model as the
`approval` argument (with `status: "Active"` for a campaign). If the model changes any field after
approval, the MCP refuses and the user must approve again. The format mirrors oc-mcp
`common/approval.py`; both sides must change together. Number formatting differs for values like
`1.0` (Python) and `1` (JS): keep numeric fields in the payload integer or string.

### The Approve button (client)

LibreChat's existing tool-approval card is the Approve button. Turn it on for the guarded tools in
`librechat.yaml`, under `endpoints.agents` (replace `optculture-internal` with the MCP server's name):

```yaml
endpoints:
  agents:
    toolApproval:
      enabled: true
      mode: default
      ask:
        - "mcp:optculture-internal:schedule_email_campaign"
        - "mcp:optculture-internal:send_campaign_test"
        - "mcp:optculture-internal:send_test_message"
      allowAlways: false   # every activation and test send needs its own click
      reason: "Review {tool} before it goes out."
```

When the user approves or edits one of those calls, `client/src/utils/p3Approval.ts` asks
`POST /api/p3/approval` to sign the exact arguments they saw and resumes the run with an `edit`
decision that adds `approval` to the arguments. Other tools are untouched. If signing fails the
decision is sent unchanged and the MCP refuses the call and says why. Note that every call to
`schedule_email_campaign` pauses for review, including draft saves, because the card can't tell a
draft from an activation before the call is made.
