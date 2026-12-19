import { normalizePhone } from './store.js';

export const SUPPORTFLOW_CUSTOM_FIELDS = [
  { name: 'last_order_id', type: 'text' },
  { name: 'support_status', type: 'text' },
  { name: 'ticket_id', type: 'text' },
  { name: 'preferred_language', type: 'text' },
];

export const SUPPORTFLOW_TAGS = [
  'order-tracking',
  'cancelled',
  'cancellation-denied',
  'product-inquiry',
  'escalated',
  'resolved',
];

function buildAuthHeader(token, prefix = 'Bearer') {
  if (!token) return null;
  if (!prefix || prefix.toLowerCase() === 'raw') return token;
  return `${prefix} ${token}`;
}

export function createKippsClient(config = {}) {
  const baseUrl = (config.baseUrl || process.env.KIPPS_BASE_URL || 'https://backend.kipps.ai').replace(/\/$/, '');
  const apiKey = config.apiKey ?? process.env.KIPPS_API_KEY ?? '';
  const authPrefix = config.authPrefix ?? process.env.KIPPS_AUTH_PREFIX ?? 'Api-Key';
  const username = config.username ?? process.env.KIPPS_USERNAME ?? '';
  const password = config.password ?? process.env.KIPPS_PASSWORD ?? '';
  const agentUuid = config.agentUuid ?? process.env.KIPPS_WHATSAPP_AGENT_UUID ?? '';
  const whatsappNumber = config.whatsappNumber ?? process.env.KIPPS_WHATSAPP_NUMBER ?? '';
  const fetchImpl = config.fetchImpl || fetch;

  let cachedJwt = null;

  function isConfigured() {
    return Boolean(apiKey || (username && password));
  }

  async function getAuthHeader() {
    if (apiKey) {
      return buildAuthHeader(apiKey, authPrefix);
    }
    if (cachedJwt) {
      return `Bearer ${cachedJwt}`;
    }
    if (username && password) {
      const res = await fetchImpl(`${baseUrl}/api/login/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Kipps /api/login/ failed (${res.status}): ${text}`);
      }
      const data = await res.json();
      cachedJwt = data.access;
      return `Bearer ${cachedJwt}`;
    }
    return null;
  }

  async function request(endpoint, { method = 'GET', body } = {}) {
    const authHeader = await getAuthHeader();
    if (!authHeader) {
      return {
        skipped: true,
        reason: 'KIPPS_API_KEY or KIPPS_USERNAME/KIPPS_PASSWORD not configured',
        endpoint,
        method,
        body,
      };
    }

    const headers = {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    };

    const res = await fetchImpl(`${baseUrl}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let parsed;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        endpoint,
        error: parsed,
      };
    }

    return {
      ok: true,
      status: res.status,
      endpoint,
      data: parsed,
    };
  }

  async function getContactByPhone(phoneNumber) {
    const phone = normalizePhone(phoneNumber);
    if (!phone) return { ok: false, error: 'Missing phone_number' };
    return request(`/api/v1/contacts/view-details/${encodeURIComponent(phone)}/`);
  }

  async function upsertContact({
    phone_number,
    first_name,
    last_name,
    email,
    tags = [],
    custom_fields = {},
    source = 'WHATSAPP',
  }) {
    const phone = normalizePhone(phone_number);
    if (!phone) {
      return { ok: false, skipped: true, reason: 'phone_number is required for Kipps CMS sync' };
    }

    if (!isConfigured()) {
      return {
        ok: true,
        skipped: true,
        reason: 'Kipps credentials not set yet (dry-run preview)',
        payload: { phone_number: phone, first_name, last_name, email, tags, custom_fields, source },
      };
    }

    const existing = await getContactByPhone(phone);
    const contactId = existing?.data?.id || existing?.data?.contact?.id;

    if (existing.ok && contactId) {
      const existingTags = Array.isArray(existing.data?.tags)
        ? existing.data.tags.map((t) => (typeof t === 'string' ? t : t.name)).filter(Boolean)
        : [];
      const mergedTags = Array.from(new Set([...existingTags, ...tags]));
      const existingFields = existing.data?.custom_fields || {};

      const patchPayload = {
        ...(first_name ? { first_name } : {}),
        ...(last_name ? { last_name } : {}),
        ...(email ? { email } : {}),
        tags: mergedTags,
        custom_fields: { ...existingFields, ...custom_fields },
        source,
      };
      return request(`/api/v1/contacts/contacts/${contactId}/`, {
        method: 'PATCH',
        body: patchPayload,
      });
    }

    const createPayload = {
      phone_number: phone,
      ...(first_name ? { first_name } : {}),
      ...(last_name ? { last_name } : {}),
      ...(email ? { email } : {}),
      tags,
      custom_fields,
      source,
    };
    return request('/api/v1/contacts/contacts/', {
      method: 'POST',
      body: createPayload,
    });
  }

  async function ensureCmsSchema() {
    if (!isConfigured()) {
      return { ok: false, skipped: true, reason: 'Kipps credentials not configured' };
    }

    const existingFieldsRes = await request('/api/v1/contacts/custom-fields/');
    const existingFieldNames = new Set(
      (existingFieldsRes?.data?.results || existingFieldsRes?.data || []).map((f) => f.name)
    );

    const fieldResults = [];
    for (const field of SUPPORTFLOW_CUSTOM_FIELDS) {
      if (existingFieldNames.has(field.name)) {
        fieldResults.push({ name: field.name, status: 'exists' });
        continue;
      }
      const created = await request('/api/v1/contacts/custom-fields/', {
        method: 'POST',
        body: field,
      });
      fieldResults.push({ name: field.name, status: created.ok ? 'created' : 'error', detail: created });
    }

    const existingTagsRes = await request('/api/v1/contacts/tags/');
    const existingTagNames = new Set(
      (existingTagsRes?.data?.results || existingTagsRes?.data || []).map((t) => t.name)
    );

    const tagResults = [];
    for (const name of SUPPORTFLOW_TAGS) {
      if (existingTagNames.has(name)) {
        tagResults.push({ name, status: 'exists' });
        continue;
      }
      const created = await request('/api/v1/contacts/tags/', {
        method: 'POST',
        body: { name },
      });
      tagResults.push({ name, status: created.ok ? 'created' : 'error', detail: created });
    }

    return { ok: true, fields: fieldResults, tags: tagResults };
  }

  async function sendWhatsAppTemplate({ to, template_name, parameters, template_components = null }) {
    if (!to || !template_name) {
      return { ok: false, skipped: true, reason: 'Both `to` and `template_name` are required' };
    }

    const basePayload = {
      to: normalizePhone(to),
      template_name,
      ...(agentUuid ? { agent_uuid: agentUuid } : {}),
      ...(whatsappNumber ? { whatsapp_number: whatsappNumber } : {}),
    };

    const bodyComp = Array.isArray(template_components)
      ? template_components.find((c) => String(c?.type).toLowerCase() === 'body')
      : null;
    const bodyTexts = Array.isArray(bodyComp?.parameters)
      ? bodyComp.parameters.map((p) => (typeof p === 'string' ? p : String(p?.text ?? '')))
      : null;

    if (parameters || !bodyTexts) {
      return request('/integrations/whatsapp-agent/send-template/', {
        method: 'POST',
        body: {
          ...basePayload,
          ...(parameters ? { parameters } : {}),
          ...(template_components ? { template_components } : {}),
        },
      });
    }

    const attempts = [
      {
        endpoint: '/integrations/whatsapp-agent/send-template/',
        body: { ...basePayload, parameters: { body: bodyTexts } },
      },
      {
        endpoint: '/integrations/whatsapp-agent/send-template/',
        body: {
          ...basePayload,
          parameters: { body: bodyTexts.map((text) => ({ type: 'text', text })) },
        },
      },
      {
        endpoint: '/integrations/external/whatsapp/send-template/',
        body: {
          to: normalizePhone(to),
          template_name,
          ...(agentUuid ? { agent_uuid: agentUuid } : {}),
          parameters: { body: bodyTexts },
          template_components,
        },
      },
    ];

    let lastResult = null;
    for (const attempt of attempts) {
      lastResult = await request(attempt.endpoint, {
        method: 'POST',
        body: attempt.body,
      });
      if (lastResult.ok || lastResult.skipped || lastResult.status !== 400) {
        return lastResult;
      }
    }
    return lastResult;
  }

  async function triggerCampaignWebhook({ campaignUuid, contact }) {
    if (!campaignUuid) {
      return { ok: false, skipped: true, reason: 'KIPPS_FOLLOWUP_CAMPAIGN_UUID not set' };
    }
    return request(`/campaign/webhook/${campaignUuid}/inbound/`, {
      method: 'POST',
      body: contact,
    });
  }

  return {
    isConfigured,
    request,
    getContactByPhone,
    upsertContact,
    ensureCmsSchema,
    sendWhatsAppTemplate,
    triggerCampaignWebhook,
  };
}
