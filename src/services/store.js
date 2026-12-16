import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_PATH = path.resolve(__dirname, '../../data/seed.json');
const RUNTIME_PATH = path.resolve(__dirname, '../../data/runtime-store.json');

const CANCELLABLE_STATUSES = new Set(['processing', 'packed', 'confirmed']);

/**
 * Normalize phone numbers to digits with leading '+' for consistent matching.
 */
export function normalizePhone(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits}`;
}

export function createStore({ persist = false } = {}) {
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
  let state = structuredClone(seed);
  state.activityLog = [];

  if (persist && fs.existsSync(RUNTIME_PATH)) {
    state = JSON.parse(fs.readFileSync(RUNTIME_PATH, 'utf8'));
  }

  function save() {
    if (persist) {
      fs.writeFileSync(RUNTIME_PATH, JSON.stringify(state, null, 2));
    }
  }

  function logActivity(entry) {
    state.activityLog.unshift({
      id: `EVT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    state.activityLog = state.activityLog.slice(0, 100);
    save();
  }

  function findOrder({ orderId, phoneNumber }) {
    if (orderId) {
      const normalizedId = String(orderId).trim().toUpperCase().replace(/^#/, '');
      const exact = state.orders.find((o) => o.order_id.toUpperCase() === normalizedId);
      if (exact) return exact;
    }
    if (phoneNumber) {
      const norm = normalizePhone(phoneNumber);
      const matches = state.orders.filter((o) => normalizePhone(o.phone_number) === norm);
      if (matches.length > 0) {
        return matches[matches.length - 1];
      }
    }
    return null;
  }

  function cancelOrder({ orderId, phoneNumber, reason = 'Customer requested cancellation' }) {
    const order = findOrder({ orderId, phoneNumber });
    if (!order) {
      return { ok: false, code: 'ORDER_NOT_FOUND', message: 'Order not found.' };
    }

    const status = String(order.status).toLowerCase();
    if (status === 'cancelled') {
      return {
        ok: true,
        alreadyCancelled: true,
        order,
        message: `Order ${order.order_id} is already cancelled.`,
      };
    }

    if (!CANCELLABLE_STATUSES.has(status)) {
      return {
        ok: false,
        code: 'NOT_ELIGIBLE',
        order,
        message: `Order ${order.order_id} is currently "${order.status}" and cannot be auto-cancelled. Offer return/escalation instead.`,
      };
    }

    order.status = 'cancelled';
    order.cancelled_at = new Date().toISOString();
    order.cancellation_reason = reason;
    order.notes = `Auto-cancelled via SupportFlow AI (${reason})`;
    save();

    return {
      ok: true,
      alreadyCancelled: false,
      order,
      refund_eta: order.payment_method.toLowerCase().includes('upi')
        ? '2-3 business days to original UPI ID'
        : 'No refund needed (COD order)',
      message: `Order ${order.order_id} has been cancelled.`,
    };
  }

  function searchProducts(query = '') {
    const q = String(query).trim().toLowerCase();
    if (!q) return state.products;
    const terms = q.split(/\s+/).filter(Boolean);
    const scored = state.products
      .map((product) => {
        const haystack = `${product.name} ${product.category} ${product.highlights} ${product.sku}`.toLowerCase();
        const hits = terms.filter((t) => haystack.includes(t)).length;
        return { product, hits };
      })
      .filter((item) => item.hits > 0)
      .sort((a, b) => b.hits - a.hits);

    return scored.length > 0 ? scored.map((s) => s.product) : state.products;
  }

  function createTicket({ phoneNumber, customerName, orderId, issueType, summary, severity = 'high', language = 'en' }) {
    const ticketNumber = `TKT-${1001 + state.tickets.length}`;
    const ticket = {
      ticket_id: ticketNumber,
      phone_number: normalizePhone(phoneNumber),
      customer_name: customerName || 'WhatsApp Customer',
      order_id: orderId || null,
      issue_type: issueType || 'order_dispute',
      summary: summary || 'Requires human support review',
      severity,
      language,
      status: 'escalated',
      created_at: new Date().toISOString(),
      resolved_at: null,
      resolution_note: null,
      followup_sent: false,
    };
    state.tickets.unshift(ticket);
    save();
    return ticket;
  }

  function resolveTicket(ticketId, resolutionNote = 'Resolved by support team') {
    const ticket = state.tickets.find((t) => t.ticket_id.toUpperCase() === String(ticketId).toUpperCase());
    if (!ticket) return null;
    ticket.status = 'resolved';
    ticket.resolved_at = new Date().toISOString();
    ticket.resolution_note = resolutionNote;
    save();
    return ticket;
  }

  function markTicketFollowupSent(ticketId) {
    const ticket = state.tickets.find((t) => t.ticket_id === ticketId);
    if (ticket) {
      ticket.followup_sent = true;
      ticket.followup_at = new Date().toISOString();
      save();
    }
    return ticket;
  }

  function getSnapshot() {
    return {
      storeName: state.storeName,
      orders: state.orders,
      products: state.products,
      tickets: state.tickets,
      activityLog: state.activityLog,
    };
  }

  return {
    findOrder,
    cancelOrder,
    searchProducts,
    createTicket,
    resolveTicket,
    markTicketFollowupSent,
    logActivity,
    getSnapshot,
  };
}
