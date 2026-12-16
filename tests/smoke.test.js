import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';

async function callJson(server, method, path, body) {
  const addr = server.address();
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

describe('SupportFlow AI — 4 Core Autonomous Scenarios', () => {
  it('handles order lookup, cancellation eligibility, product FAQ, escalation, and follow-up', async () => {
    const kippsCalls = [];
    const mockFetch = async (url, init) => {
      kippsCalls.push({ url, method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null });
      if (url.includes('/view-details/')) {
        return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 });
      }
      return new Response(JSON.stringify({ id: 'contact-uuid-1' }), { status: 200 });
    };

    const { app } = createApp({
      persist: false,
      kippsConfig: {
        apiKey: 'test-kipps-key',
        fetchImpl: mockFetch,
      },
    });

    const server = app.listen(0);
    try {
      // 1. Order Status Lookup (ORD-102 delayed) -> SAVE + ACTION
      const statusRes = await callJson(server, 'POST', '/api/orders/check', {
        order_id: 'ORD-102',
        phone_number: '+910000000102',
        language: 'hinglish',
      });
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.data.found, true);
      assert.equal(statusRes.data.order.status, 'delayed');
      assert.equal(statusRes.data.cms_sync.ok, true);

      // 2a. Eligible Cancellation (ORD-103 processing -> cancelled)
      const cancelOk = await callJson(server, 'POST', '/api/orders/cancel', {
        order_id: 'ORD-103',
        phone_number: '+910000000103',
        reason: 'Ordered wrong item',
      });
      assert.equal(cancelOk.status, 200);
      assert.equal(cancelOk.data.ok, true);
      assert.equal(cancelOk.data.order.status, 'cancelled');

      // 2b. Ineligible Cancellation (ORD-104 shipped -> denied)
      const cancelDenied = await callJson(server, 'POST', '/api/orders/cancel', {
        order_id: 'ORD-104',
        phone_number: '+910000000104',
      });
      assert.equal(cancelDenied.status, 200);
      assert.equal(cancelDenied.data.ok, false);
      assert.equal(cancelDenied.data.code, 'NOT_ELIGIBLE');

      // 3. Product FAQ Search
      const productRes = await callJson(server, 'POST', '/api/products/search', {
        query: 'earbuds',
        phone_number: '+910000000101',
      });
      assert.equal(productRes.status, 200);
      assert.equal(productRes.data.products[0].sku, 'SKU-EAR-01');
      assert.equal(productRes.data.products[0].cod_available, true);

      // 4a. Escalate Missing/Disputed Delivered Order (ORD-101)
      const escRes = await callJson(server, 'POST', '/api/tickets/escalate', {
        order_id: 'ORD-101',
        phone_number: '+910000000101',
        summary: 'Delivered status shown but customer did not receive package',
        language: 'hinglish',
      });
      assert.equal(escRes.status, 200);
      assert.equal(escRes.data.escalated, true);
      assert.match(escRes.data.ticket.ticket_id, /^TKT-\d+/);

      // 4b. Resolve Ticket & Trigger Follow-Up
      const resolveRes = await callJson(
        server,
        'POST',
        `/api/tickets/${escRes.data.ticket.ticket_id}/resolve`,
        { resolution_note: 'Replacement dispatched' }
      );
      assert.equal(resolveRes.status, 200);
      assert.equal(resolveRes.data.ok, true);
      assert.equal(resolveRes.data.ticket.status, 'resolved');

      // 4c. Unified /api/agent/action endpoint (single Kipps API Function)
      const unifiedOrder = await callJson(server, 'POST', '/api/agent/action', {
        action: 'check_order',
        order_id: 'ORD-104',
        phone_number: '+910000000104',
      });
      assert.equal(unifiedOrder.status, 200);
      assert.equal(unifiedOrder.data.found, true);
      assert.equal(unifiedOrder.data.order.status, 'shipped');

      assert.ok(
        kippsCalls.some((c) => c.url.endsWith('/api/v1/contacts/contacts/') && c.method === 'POST'),
        'Expected Kipps CMS contact creation call'
      );
    } finally {
      server.close();
    }
  });
});
