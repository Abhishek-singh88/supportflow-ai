import express from 'express';

function verifySecret(req, res, next) {
  const configuredSecret = process.env.SUPPORTFLOW_API_SECRET;
  if (!configuredSecret || configuredSecret === 'change-me-supportflow-secret') {
    return next();
  }
  const provided = req.headers['x-supportflow-secret'] || req.query.secret;
  if (provided !== configuredSecret) {
    return res.status(401).json({ error: 'Unauthorized: invalid x-supportflow-secret' });
  }
  return next();
}

export function createApiRouter({ store, kipps, engine }) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SupportFlow AI',
      kipps_configured: kipps.isConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/dashboard', (_req, res) => {
    res.json({
      ...store.getSnapshot(),
      kipps_configured: kipps.isConfigured(),
    });
  });

  // Setup helper to ensure Kipps CMS custom fields & tags exist
  router.post('/kipps/setup-schema', verifySecret, async (_req, res, next) => {
    try {
      const result = await kipps.ensureCmsSchema();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Unified endpoint so Kipps WhatsApp Agent only needs ONE API Function
  router.post('/agent/action', verifySecret, async (req, res, next) => {
    try {
      const result = await engine.handleUnifiedAction(req.body || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Explicit SAVE step endpoint (also called internally by order/product/escalation routes)
  router.post('/kipps/sync-contact', verifySecret, async (req, res, next) => {
    try {
      const result = await kipps.upsertContact(req.body || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Scenario 1: Order status lookup (supports both POST for Kipps API Functions and GET for quick queries)
  router.post('/orders/check', verifySecret, async (req, res, next) => {
    try {
      const result = await engine.checkOrderStatus(req.body || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders/check', verifySecret, async (req, res, next) => {
    try {
      const result = await engine.checkOrderStatus(req.query || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Scenario 2: Order cancellation with eligibility check
  router.post('/orders/cancel', verifySecret, async (req, res, next) => {
    try {
      const result = await engine.processOrderCancellation(req.body || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Scenario 3: Product catalog & COD/warranty FAQ
  router.post('/products/search', verifySecret, async (req, res, next) => {
    try {
      const result = await engine.searchProducts(req.body || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/products/search', verifySecret, async (req, res, next) => {
    try {
      const result = await engine.searchProducts(req.query || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Scenario 4a: Human escalation + ticket + owner alert
  router.post('/tickets/escalate', verifySecret, async (req, res, next) => {
    try {
      const result = await engine.escalateToHuman(req.body || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Scenario 4b: Resolve ticket + trigger automated follow-up
  router.post('/tickets/:ticketId/resolve', verifySecret, async (req, res, next) => {
    try {
      const result = await engine.resolveAndFollowup({
        ticket_id: req.params.ticketId,
        resolution_note: req.body?.resolution_note,
      });
      if (!result.ok) return res.status(404).json(result);
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
