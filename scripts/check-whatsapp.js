import 'dotenv/config';
import { createKippsClient } from '../src/services/kippsClient.js';

const kipps = createKippsClient();

async function main() {
  if (!kipps.isConfigured()) {
    console.error('Set KIPPS_API_KEY in .env first.');
    process.exit(1);
  }

  const agents = await kipps.request('/integrations/external/whatsapp/agents/');
  console.log('WhatsApp Agents:', JSON.stringify(agents, null, 2));

  const agentUuid = process.env.KIPPS_WHATSAPP_AGENT_UUID;
  const templates = await kipps.request(
    `/integrations/external/whatsapp/templates/${agentUuid ? `?agent_uuid=${encodeURIComponent(agentUuid)}` : ''}`
  );
  console.log('WhatsApp Templates:', JSON.stringify(templates, null, 2));

  const templateId = process.env.KIPPS_FOLLOWUP_TEMPLATE || templates?.data?.[0]?.id;
  if (agentUuid && templateId) {
    const fields = await kipps.request(
      `/integrations/external/whatsapp/template-fields/?agent_uuid=${encodeURIComponent(agentUuid)}&template_id=${encodeURIComponent(templateId)}`
    );
    console.log('Template Fields:', JSON.stringify(fields, null, 2));
  }

  if (agentUuid) {
    const rawTemplates = await kipps.request(
      `/integrations/get-whatsapp-templates/?whatsapp_agent_id=${encodeURIComponent(agentUuid)}`
    );
    console.log('Raw Meta Templates:', JSON.stringify(rawTemplates, null, 2));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
