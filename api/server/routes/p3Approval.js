const express = require('express');
const { logger } = require('@librechat/data-schemas');
const { APPROVABLE_TOOLS, issueApproval } = require('@librechat/api');
const { requireJwtAuth, checkBan } = require('~/server/middleware');

/**
 * Backend of the Approve button for the OptCulture MCP's Draft-only guard, mounted at
 * /api/p3/approval.
 *
 * `POST /` with `{ tool, payload }`: `payload` is exactly what the model sent to the tool.
 * The signed approval is for the logged-in P3 user, that tool and that payload only. It is
 * returned to the Approve button, which hands it to the model as the `approval` argument.
 * Needs MCP_APPROVAL_SECRET, the same value the MCP uses.
 */
const router = express.Router();
router.use(requireJwtAuth);
router.use(checkBan);

router.post('/', (req, res) => {
  const secret = process.env.MCP_APPROVAL_SECRET;
  if (!secret) {
    logger.error('[p3Approval] MCP_APPROVAL_SECRET is not set');
    return res.status(503).json({ error: 'approval_not_configured' });
  }
  const { tool, payload } = req.body ?? {};
  if (!APPROVABLE_TOOLS.includes(tool)) {
    return res.status(400).json({ error: 'tool_not_approvable' });
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return res.status(400).json({ error: 'invalid_payload' });
  }
  const userId = Number(req.user?.p3Id);
  if (!Number.isSafeInteger(userId)) {
    return res.status(409).json({ error: 'not_a_p3_user' });
  }
  const approval = issueApproval({ secret, userId, tool, body: payload });
  logger.info(`[p3Approval] Approval issued for P3 user ${userId}, tool ${tool}`);
  return res.status(200).json({ approval });
});

module.exports = router;
