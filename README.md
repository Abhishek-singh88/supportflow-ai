# SupportFlow AI — Autonomous WhatsApp Customer Support Agent

Built for **Kipps.AI Developer Hackathon — Season 2** (*Customer Support Track*).

SupportFlow AI is an autonomous multi-step WhatsApp support workflow for Indian SMBs. It uses **Kipps WhatsApp Agent** (text, voice notes, images in English, Hindi, and Hinglish), **Kipps CMS** (customer contacts, custom fields, and tags), **Node.js + Express**, and **n8n** to execute an end-to-end **SAVE → ACTION → ESCALATE → FOLLOW-UP** loop.

## Architecture

```mermaid
flowchart LR
    User["Customer on WhatsApp (EN / HI / Hinglish / Voice / Photo)"] --> KippsWA["Kipps WhatsApp AI Agent"]
    KippsWA -->|"API Functions"| API["SupportFlow AI Express Backend"]
    API -->|"1. SAVE (Contacts, Tags, Custom Fields)"| KippsCMS["Kipps.AI CMS API"]
    API -->|"2. ACTION (Lookup / Cancel / FAQ)"| Store["Orders, Products & Tickets Store"]
    API -->|"3. ESCALATE & FOLLOW-UP Events"| N8N["n8n Workflow Orchestrator"]
    N8N -->|"Owner Alert / Follow-Up Trigger"| KippsWA
```

## Kipps.AI Dual-Channel Integration

| Step | Purpose | Kipps API / Feature Used |
| :--- | :--- | :--- |
| **WhatsApp Agent** | Natural language, Hindi/Hinglish, voice notes, images & store FAQ | Kipps WhatsApp AI Agent + Knowledge Base (`data/store-policy.md`) + `fx Functions` (`API Function`) |
| **SAVE (Kipps CMS)** | Lookup, create/update contacts, custom fields & tags | `GET /api/v1/contacts/view-details/{phone_number}/`, `POST /api/v1/contacts/contacts/`, `PATCH /api/v1/contacts/contacts/{id}/` |
| **Schema Setup** | Provision custom fields (`last_order_id`, `support_status`, `ticket_id`, `preferred_language`) & tags | `POST /api/v1/contacts/custom-fields/`, `POST /api/v1/contacts/tags/` |
| **FOLLOW-UP** | Trigger post-resolution follow-up messages | `POST /integrations/whatsapp-agent/send-template/` & `POST /campaign/webhook/{campaign_uuid}/inbound/` |

## Quick Start

1. **Install dependencies & configure environment:**
   ```bash
   cp .env.example .env
   npm install
   ```
   Fill in `KIPPS_API_KEY` (from Kipps Dashboard → **Developers**) in `.env`.

2. **Initialize Kipps CMS custom fields & tags (and verify WhatsApp templates):**
   ```bash
   npm run setup:kipps
   npm run check:wa
   ```

3. **Run the SupportFlow AI backend & Ops Console:**
   ```bash
   npm start
   ```
   Open `http://localhost:3000` for the live Ops Console (Orders, Escalation Tickets, and Workflow Activity).

4. **Start local n8n (Docker) & import workflow:**
   ```bash
   docker compose up -d
   ```
   Open `http://localhost:5678` and import `workflows/supportflow-n8n.json`.

5. **Run automated smoke tests:**
   ```bash
   npm test
   ```

## Backend API Endpoints

- `POST /api/agent/action` — Unified endpoint for Kipps WhatsApp Agent `API Function` (`action`: `check_order` | `cancel_order` | `product_faq` | `escalate`)
- `POST /api/orders/check` — Order lookup + Kipps CMS contact sync (`SAVE → ACTION`)
- `POST /api/orders/cancel` — Cancellation eligibility check + Kipps CMS tagging
- `POST /api/products/search` — Product catalog, pricing, COD & warranty search
- `POST /api/tickets/escalate` — Create escalation ticket, tag Kipps CMS `escalated`, notify owner & n8n
- `POST /api/tickets/:ticketId/resolve` — Resolve ticket, tag Kipps CMS `resolved`, trigger `FOLLOW-UP`
- `GET /api/dashboard` — Live Ops Console data (`http://localhost:3000`)

## Demo Scenarios

1. **Order Status (Hinglish/English):** *"Mera order ORD-102 kahan hai?"* → Updates Kipps CMS + replies with courier & ETA.
2. **Order Cancellation:** *"Cancel order ORD-103"* → Eligible (`processing`), auto-cancels & tags `cancelled` vs. `ORD-104` (`shipped`) → politely declines & offers escalation.
3. **Product FAQ:** *"Do you have COD on DesiPods Pro?"* → Returns price, warranty, and COD availability.
4. **Escalation & Follow-Up:** *"ORD-101 shows delivered but I didn't receive it!"* → Creates ticket `TKT-1001`, tags Kipps CMS `escalated`, alerts owner, and clicking **Resolve & Follow-Up** in the Ops Console marks `resolved` and triggers automated customer follow-up.
5. **Voice Notes & Image Understanding (Bonus):** Send a Hindi/Hinglish voice note or a damaged product photo on WhatsApp — Kipps transcribes/analyzes it and invokes `supportflow_action` automatically.
