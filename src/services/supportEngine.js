import { normalizePhone } from './store.js';

function splitName(fullName = '') {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  return {
    first_name: parts[0] || undefined,
    last_name: parts.length > 1 ? parts.slice(1).join(' ') : undefined,
  };
}

function resolveEffectivePhone(phoneNumber, order) {
  if (phoneNumber) return normalizePhone(phoneNumber);
  const rawFallback = order?.phone_number || '';
  if (process.env.DEMO_CUSTOMER_PHONE && (!rawFallback || rawFallback.startsWith('+910000000'))) {
    return normalizePhone(process.env.DEMO_CUSTOMER_PHONE);
  }
  return normalizePhone(rawFallback);
}

export async function emitN8nEvent(eventType, payload, fetchImpl = fetch) {
  const webhookUrl = process.env.N8N_WEBHOOK_URL;
  if (!webhookUrl) {
    return { skipped: true, reason: 'N8N_WEBHOOK_URL not configured' };
  }
  try {
    const res = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: eventType,
        timestamp: new Date().toISOString(),
        ...payload,
      }),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function createSupportEngine({ store, kipps, notifyN8n = emitN8nEvent }) {
  async function checkOrderStatus({ order_id, phone_number, customer_name, language = 'en' }) {
    const order = store.findOrder({ orderId: order_id, phoneNumber: phone_number });
    const effectivePhone = resolveEffectivePhone(phone_number, order);
    const effectiveName = customer_name || order?.customer_name;
    const { first_name, last_name } = splitName(effectiveName);

    const tags = ['order-tracking'];
    if (order?.status === 'delayed') tags.push('delayed');

    const cmsResult = effectivePhone
      ? await kipps.upsertContact({
          phone_number: effectivePhone,
          first_name,
          last_name,
          tags,
          custom_fields: {
            ...(order ? { last_order_id: order.order_id } : {}),
            support_status: order ? `order_${order.status}` : 'order_not_found',
            preferred_language: language,
          },
        })
      : { skipped: true, reason: 'No phone_number provided' };

    store.logActivity({
      step: 'SAVE_AND_ACTION',
      action: 'check_order_status',
      order_id: order?.order_id || order_id || null,
      phone_number: effectivePhone || null,
      status: order ? order.status : 'not_found',
      cms_synced: Boolean(cmsResult?.ok && !cmsResult?.skipped),
    });

    await notifyN8n('order_status_checked', {
      order,
      phone_number: effectivePhone,
      language,
    });

    if (!order) {
      return {
        found: false,
        message: 'Order not found. Ask the customer to confirm their Order ID (e.g., ORD-101) or registered phone number.',
        cms_sync: cmsResult,
      };
    }

    return {
      found: true,
      order,
      recommended_action: order.status === 'delivered' ? 'confirm_receipt_or_escalate_if_missing' : 'share_live_status',
      cms_sync: cmsResult,
    };
  }

  async function processOrderCancellation({
    order_id,
    phone_number,
    customer_name,
    reason = 'Customer requested cancellation',
    language = 'en',
  }) {
    const result = store.cancelOrder({ orderId: order_id, phoneNumber: phone_number, reason });
    const order = result.order;
    const effectivePhone = resolveEffectivePhone(phone_number, order);
    const { first_name, last_name } = splitName(customer_name || order?.customer_name);

    const tag = result.ok ? 'cancelled' : 'cancellation-denied';
    const cmsResult = effectivePhone
      ? await kipps.upsertContact({
          phone_number: effectivePhone,
          first_name,
          last_name,
          tags: [tag],
          custom_fields: {
            ...(order ? { last_order_id: order.order_id } : {}),
            support_status: result.ok ? 'order_cancelled' : 'cancellation_ineligible',
            preferred_language: language,
          },
        })
      : { skipped: true, reason: 'No phone_number provided' };

    store.logActivity({
      step: 'SAVE_AND_ACTION',
      action: 'cancel_order',
      order_id: order?.order_id || order_id || null,
      phone_number: effectivePhone || null,
      eligible: result.ok,
      cms_synced: Boolean(cmsResult?.ok && !cmsResult?.skipped),
    });

    await notifyN8n('order_cancellation_processed', {
      result,
      phone_number: effectivePhone,
      language,
    });

    return {
      ...result,
      cms_sync: cmsResult,
    };
  }

  async function searchProducts({ query, phone_number, customer_name, language = 'en' }) {
    const matches = store.searchProducts(query);
    const effectivePhone = resolveEffectivePhone(phone_number, null);
    const { first_name, last_name } = splitName(customer_name);

    const cmsResult = effectivePhone
      ? await kipps.upsertContact({
          phone_number: effectivePhone,
          first_name,
          last_name,
          tags: ['product-inquiry'],
          custom_fields: {
            preferred_language: language,
          },
        })
      : { skipped: true, reason: 'No phone_number provided' };

    store.logActivity({
      step: 'SAVE_AND_ACTION',
      action: 'product_search',
      query: query || 'all',
      matches: matches.length,
      phone_number: effectivePhone || null,
    });

    return {
      count: matches.length,
      products: matches,
      cms_sync: cmsResult,
    };
  }

  async function escalateToHuman({
    order_id,
    phone_number,
    customer_name,
    issue_type = 'missing_or_disputed_order',
    summary,
    severity = 'high',
    language = 'en',
  }) {
    const order = store.findOrder({ orderId: order_id, phoneNumber: phone_number });
    const effectivePhone = resolveEffectivePhone(phone_number, order);
    const effectiveName = customer_name || order?.customer_name || 'WhatsApp Customer';
    const { first_name, last_name } = splitName(effectiveName);

    const ticket = store.createTicket({
      phoneNumber: effectivePhone,
      customerName: effectiveName,
      orderId: order?.order_id || order_id || null,
      issueType: issue_type,
      summary: summary || `Escalated ${issue_type} for ${order?.order_id || 'customer'}`,
      severity,
      language,
    });

    const cmsResult = effectivePhone
      ? await kipps.upsertContact({
          phone_number: effectivePhone,
          first_name,
          last_name,
          tags: ['escalated'],
          custom_fields: {
            ...(ticket.order_id ? { last_order_id: ticket.order_id } : {}),
            support_status: 'escalated',
            ticket_id: ticket.ticket_id,
            preferred_language: language,
          },
        })
      : { skipped: true, reason: 'No phone_number provided' };

    const ownerPhone = process.env.KIPPS_OWNER_WHATSAPP;
    const ownerTemplate = process.env.KIPPS_OWNER_ALERT_TEMPLATE;
    const ownerAlertResult =
      ownerPhone && ownerTemplate
        ? await kipps.sendWhatsAppTemplate({
            to: ownerPhone,
            template_name: ownerTemplate,
            parameters: {
              body_1: ticket.ticket_id,
              body_2: effectiveName,
              body_3: ticket.order_id || 'N/A',
              body_4: ticket.summary,
            },
          })
        : {
            skipped: true,
            reason: 'Owner template alert sent via n8n/console (configure KIPPS_OWNER_WHATSAPP & KIPPS_OWNER_ALERT_TEMPLATE for Kipps template)',
          };

    store.logActivity({
      step: 'ESCALATE',
      action: 'create_ticket_and_alert_owner',
      ticket_id: ticket.ticket_id,
      order_id: ticket.order_id,
      phone_number: effectivePhone || null,
      cms_synced: Boolean(cmsResult?.ok && !cmsResult?.skipped),
    });

    const n8nResult = await notifyN8n('ticket_escalated', {
      ticket,
      order,
      owner_phone: ownerPhone || null,
    });

    return {
      escalated: true,
      ticket,
      cms_sync: cmsResult,
      owner_alert: ownerAlertResult,
      n8n_event: n8nResult,
    };
  }

  async function resolveAndFollowup({ ticket_id, resolution_note = 'Issue resolved by support team' }) {
    const ticket = store.resolveTicket(ticket_id, resolution_note);
    if (!ticket) {
      return { ok: false, error: `Ticket ${ticket_id} not found` };
    }

    const { first_name, last_name } = splitName(ticket.customer_name);
    const cmsResult = ticket.phone_number
      ? await kipps.upsertContact({
          phone_number: ticket.phone_number,
          first_name,
          last_name,
          tags: ['resolved'],
          custom_fields: {
            ...(ticket.order_id ? { last_order_id: ticket.order_id } : {}),
            support_status: 'resolved',
            ticket_id: ticket.ticket_id,
            preferred_language: ticket.language,
          },
        })
      : { skipped: true, reason: 'No phone_number on ticket' };

    let followupResult = { skipped: true, reason: 'Dispatched via n8n follow-up workflow' };
    if (process.env.KIPPS_FOLLOWUP_CAMPAIGN_UUID && ticket.phone_number) {
      followupResult = await kipps.triggerCampaignWebhook({
        campaignUuid: process.env.KIPPS_FOLLOWUP_CAMPAIGN_UUID,
        contact: {
          phone_number: ticket.phone_number,
          first_name,
          last_name,
          ticket_id: ticket.ticket_id,
          order_id: ticket.order_id,
          resolution_note,
        },
      });
    } else if (process.env.KIPPS_FOLLOWUP_TEMPLATE && ticket.phone_number) {
      const bodyParams = [ticket.customer_name, ticket.ticket_id, resolution_note].map((v) => ({
        type: 'text',
        text: String(v),
      }));
      followupResult = await kipps.sendWhatsAppTemplate({
        to: ticket.phone_number,
        template_name: process.env.KIPPS_FOLLOWUP_TEMPLATE,
        template_components: [{ type: 'body', parameters: bodyParams }],
      });
    }

    store.markTicketFollowupSent(ticket.ticket_id);
    console.log('[Kipps FollowUp]', JSON.stringify(followupResult));
    store.logActivity({
      step: 'FOLLOW_UP',
      action: 'resolve_and_followup',
      ticket_id: ticket.ticket_id,
      phone_number: ticket.phone_number,
      cms_synced: Boolean(cmsResult?.ok && !cmsResult?.skipped),
      followup_ok: Boolean(followupResult?.ok),
      followup_detail: followupResult?.ok ? 'Sent via Kipps WhatsApp' : (followupResult?.reason || followupResult?.error?.detail || followupResult?.status || 'Logged'),
    });

    const n8nResult = await notifyN8n('ticket_resolved_followup', {
      ticket,
      resolution_note,
    });

    return {
      ok: true,
      ticket,
      cms_sync: cmsResult,
      kipps_followup: followupResult,
      n8n_event: n8nResult,
    };
  }

  async function handleUnifiedAction(payload = {}) {
    const action = String(payload.action || '').trim().toLowerCase();
    const order_id = payload.order_id;
    const phone_number = payload.phone_number;
    const customer_name = payload.customer_name;
    const language = payload.language || 'en';
    const query = payload.query || payload.summary || payload.reason || '';

    switch (action) {
      case 'check_order':
      case 'order_status':
        return checkOrderStatus({ order_id, phone_number, customer_name, language });
      case 'cancel_order':
        return processOrderCancellation({
          order_id,
          phone_number,
          customer_name,
          reason: query || 'Customer requested cancellation',
          language,
        });
      case 'product_faq':
      case 'search_products':
        return searchProducts({ query, phone_number, customer_name, language });
      case 'escalate':
      case 'escalate_to_human':
        return escalateToHuman({
          order_id,
          phone_number,
          customer_name,
          issue_type: payload.issue_type || 'missing_or_disputed_order',
          summary: query || 'Customer issue escalated for human review',
          language,
        });
      default:
        return {
          ok: false,
          error: `Unsupported action "${action}". Use one of: check_order, cancel_order, product_faq, escalate.`,
        };
    }
  }

  return {
    checkOrderStatus,
    processOrderCancellation,
    searchProducts,
    escalateToHuman,
    resolveAndFollowup,
    handleUnifiedAction,
  };
}
