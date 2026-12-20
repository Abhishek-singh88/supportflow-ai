# SupportFlow AI — Autonomous WhatsApp Customer Support Agent

> **Kipps.AI Developer Hackathon — Season 2** · **Track:** Customer Support  
> **Demo Storefront:** DesiCart Electronics & Lifestyle (Indian D2C / SMB Support)

**SupportFlow AI** is an autonomous, multi-step WhatsApp customer support agent built for small Indian businesses. Instead of acting as a single-turn FAQ bot, it executes a complete **SAVE → DECIDE & ACT → ESCALATE → FOLLOW-UP** workflow across **Kipps.AI WhatsApp Agent**, **Kipps.AI Knowledge Base**, **Kipps.AI CMS (Contacts API)**, **Node.js / Express**, and **n8n**.

---

## Problem Statement

Indian D2C and SMB brands receive hundreds of daily WhatsApp messages about order tracking, delivery delays, cancellations, COD eligibility, and missing or damaged items. Most small businesses cannot afford a 24/7 support desk, leading to slow replies, missed escalations, and lost customer trust.

## Solution Highlights

- **Dual-Channel Kipps.AI Integration:** Combines **Kipps WhatsApp Agent** (natural language + Knowledge Base RAG + `fx Functions`) with **Kipps CMS** (automatic contact upsert, custom fields, and lifecycle tags).
- **4+ Autonomous Steps (`SAVE → ACTION → ESCALATE → FOLLOW-UP`):**
  1. **Receive & Understand:** Handles **English, Hindi, Hinglish**, **WhatsApp Voice Notes**, and **Damaged Product Photos** via Gemini LLM.
  2. **Save to Kipps CMS:** Automatically looks up and creates/updates the customer contact in Kipps CMS (`last_order_id`, `support_status`, `ticket_id`, `preferred_language`, and lifecycle tags).
  3. **Decide & Act:** Checks live order status/ETA, enforces cancellation eligibility rules (`processing` = auto-cancel + refund timeline; `shipped` = policy explanation + escalation offer), or searches product catalog / store policy.
  4. **Escalate & Follow-Up:** Creates support tickets (`TKT-xxxx`), tags contacts `escalated` in Kipps CMS, routes events through **n8n**, and triggers post-resolution follow-up via **Kipps WhatsApp Templates** (`POST /integrations/whatsapp-agent/send-template/`).

---

## Architecture

![SupportFlow AI System Architecture](docs/architecture.svg)

```mermaid
flowchart LR
    User["Customer on WhatsApp\n(EN / HI / Hinglish / Voice / Photo)"] --> KippsWA["Kipps WhatsApp AI Agent\n+ Store Policy Knowledge Base"]
    KippsWA -->|"API Function:\nsupportflow_action"| API["SupportFlow AI Backend\n(Node.js + Express)"]
    API -->|"1. SAVE Contact, Tags & Custom Fields"| KippsCMS["Kipps.AI CMS API"]
    API -->|"2. DECIDE & ACT\n(Order Status / Cancel / FAQ / Ticket)"| Store["Orders, Products &\nTickets Store"]
    API -->|"3. ESCALATE & FOLLOW-UP Events"| N8N["n8n Orchestrator\n(Docker :5678)"]
    API -->|"4. Post-Resolution Template"| KippsTemplate["Kipps Send Template API"]
    KippsTemplate --> User
```

---

## How Kipps.AI Is Used

| Component | Purpose | Kipps.AI Feature / API Endpoint |
| :--- | :--- | :--- |
| **Conversational Interface** | Multilingual support (EN/HI/Hinglish), Voice Notes, Image Understanding | Kipps WhatsApp AI Agent + Gemini (`temperature: 0.2`) |
| **Store Policy RAG** | Answers COD rules, shipping timelines, refund & warranty FAQs | Kipps Knowledge Base (`data/store-policy.md`) |
| **Backend Tool Execution** | Single unified `API Function` (`supportflow_action`) | `POST /api/agent/action` (`check_order`, `cancel_order`, `product_faq`, `escalate`) |
| **Schema Provisioning** | Creates `last_order_id`, `support_status`, `ticket_id`, `preferred_language` & 6 tags | `POST /api/v1/contacts/custom-fields/`, `POST /api/v1/contacts/tags/` |
| **SAVE (Kipps CMS)** | Looks up customer by phone and creates/patches contact records | `GET /api/v1/contacts/view-details/{phone_number}/`, `POST /api/v1/contacts/contacts/`, `PATCH /api/v1/contacts/contacts/{id}/` |
| **FOLLOW-UP** | Sends post-resolution WhatsApp utility template or triggers campaign workflow | `POST /integrations/whatsapp-agent/send-template/`, `POST /campaign/webhook/{campaign_uuid}/inbound/` |

---

## Live Screenshots

### Ops Console (`http://localhost:3000`) — Orders, Escalation Tickets & Live Kipps CMS Sync
![SupportFlow AI Ops Console](docs/screenshots/ops-console.jpg)

### n8n Autonomous Event Orchestrator (`http://localhost:5678`) — Escalation & Follow-Up Routing
![n8n Workflow Execution](docs/screenshots/n8n-executions.jpg)

---

## Demo Scenarios

1. **Order Tracking (Hinglish & Hindi Voice Note):**
   *"Mera order ORD-102 kahan hai?"* → Syncs `order-tracking` + `delayed` tags to Kipps CMS and replies with BlueDart tracking ID `BD77192834`, Jaipur hub delay note, and updated ETA.
2. **Eligible vs. Ineligible Cancellation:**
   - *"Cancel order ORD-103"* (`processing`) → Auto-cancels order, tags `cancelled` in Kipps CMS, and confirms UPI refund timeline (2–3 business days).
   - *"Cancel order ORD-104"* (`shipped`) → Tags `cancellation-denied`, explains shipping policy, and offers human escalation.
3. **Product FAQ & Store Policy (Knowledge Base + API):**
   *"DesiPods Pro earbuds par COD aur warranty hai kya?"* → Answers price (`₹2,499`), COD availability, and 12-month warranty.
4. **Escalation (Missing Delivered Order / Damaged Photo) & Follow-Up:**
   *"Mera order ORD-101 delivered dikha raha hai par mujhe nahi mila!"* → Creates ticket `TKT-1001`, tags Kipps CMS `escalated`, fires n8n `Escalated` branch. Clicking **Resolve & Follow-Up** in the Ops Console marks the contact `resolved`, runs n8n `FollowUp`, and triggers Kipps `supportflow_ticket_followup`.

---

## Tech Stack

- **AI & Channels:** Kipps.AI WhatsApp Agent, Kipps Knowledge Base, Kipps Contacts CMS, Gemini LLM
- **Workflow Automation:** n8n (Docker)
- **Backend & Console:** Node.js 22, Express, Vanilla HTML/CSS/JS Ops Console
- **Tunneling (Dev/Demo):** ngrok static HTTPS domain

---

## Quick Start

1. **Install dependencies and configure environment:**
   ```bash
   cp .env.example .env
   npm install
   ```
   Fill in `KIPPS_API_KEY` (from **Kipps Dashboard → Developers**), `KIPPS_WHATSAPP_AGENT_UUID`, `KIPPS_WHATSAPP_NUMBER`, and `KIPPS_FOLLOWUP_TEMPLATE` in `.env`.

2. **Initialize Kipps CMS schema & verify WhatsApp templates:**
   ```bash
   npm run setup:kipps
   npm run check:wa
   ```

3. **Start the SupportFlow AI backend & Ops Console:**
   ```bash
   npm start
   ```
   Open `http://localhost:3000`.

4. **Start local n8n (Docker) & import workflow:**
   ```bash
   docker compose up -d
   ```
   Open `http://localhost:5678`, import [workflows/supportflow-n8n.json](workflows/supportflow-n8n.json), and **Publish** it.

5. **Run automated smoke tests:**
   ```bash
   npm test
   ```

---

## Backend API Endpoints

- `POST /api/agent/action` — Unified endpoint for Kipps WhatsApp Agent `API Function` (`action`: `check_order` | `cancel_order` | `product_faq` | `escalate`)
- `POST /api/orders/check` — Order lookup + Kipps CMS contact sync
- `POST /api/orders/cancel` — Cancellation eligibility check + Kipps CMS tagging
- `POST /api/products/search` — Product catalog, pricing, COD & warranty lookup
- `POST /api/tickets/escalate` — Create escalation ticket, tag Kipps CMS `escalated`, emit n8n event
- `POST /api/tickets/:ticketId/resolve` — Resolve ticket, tag Kipps CMS `resolved`, trigger `FOLLOW-UP`
- `GET /api/dashboard` — Live Ops Console data (`http://localhost:3000`)

---

## Project Structure

```text
SupportFlow AI/
├── data/
│   ├── seed.json               # Demo Indian SMB orders, products & initial state
│   └── store-policy.md         # Policy document uploaded to Kipps Knowledge Base
├── docs/
│   ├── architecture.svg        # System architecture diagram
│   └── screenshots/            # Ops Console & n8n execution screenshots
├── public/
│   └── index.html              # SupportFlow AI Ops & Escalation Console UI
├── scripts/
│   ├── setup-kipps-cms.js      # Provisions Kipps CMS custom fields & tags
│   └── check-whatsapp.js       # Inspects Kipps WhatsApp agents, templates & fields
├── src/
│   ├── routes/api.js           # Express API routes
│   ├── services/
│   │   ├── kippsClient.js      # Kipps.AI REST client (CMS + WhatsApp + Campaigns)
│   │   ├── store.js            # Orders, products, tickets & activity log store
│   │   └── supportEngine.js    # SAVE -> ACTION -> ESCALATE -> FOLLOW-UP orchestration
│   └── server.js               # Express server entrypoint
├── tests/
│   └── smoke.test.js           # End-to-end scenario tests (node --test)
├── workflows/
│   └── supportflow-n8n.json    # Importable n8n webhook & event router workflow
├── docker-compose.yml          # Local n8n container setup
└── kipps-schema.yaml           # Kipps.AI OpenAPI 3.0 specification reference
```
