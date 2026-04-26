# Zyphos - AI-Powered Business Apps Platform

## Overview
An agentic HRMS platform covering hire-to-retire functions with AI-driven orchestration capabilities. Built with React, Node.js/Express, and PostgreSQL.

## Architecture
- **Frontend**: React + TypeScript + Tailwind CSS + Shadcn UI
- **Backend**: Express.js with session-based authentication
- **Database**: PostgreSQL with Drizzle ORM
- **Auth**: Session-based with bcryptjs password hashing, PostgreSQL session store

## Key Features
- **Public landing page** (/) — minimalistic dark-themed homepage showcasing AI Agents, Orchestrator, API Integrators, and Page Builder; Login button → /super-admin; Register button opens a dialog to collect user info (name, email, company, company URL short code, mobile, designation, message) and submits a registration request for super admin review
- **Registration requests** — `registration_requests` table (with `short_code` column); public `POST /api/register` endpoint; admin `GET /api/registrations` and `PATCH /api/registrations/:id`; Registrations tab in Platform Users page with Approve/Reject actions
- **Company URL registration flow**: On registration, user chooses a company short code (auto-generated from company name, editable). Real-time availability check via `/api/auth/check-shortcode/:code`. If short code is already taken, returns 409 and emails all super-admin users with details. On approval, company is auto-created with the short code and the platform user is linked to it. Approval email includes the company login URL. Platform users with a companyId must log in via their company URL (e.g. `/hfactor`); logging in without a short code returns 403.
- Super-admin login (/super-admin) with email/password auth
- Dashboard with organizational overview (anonymized aggregates only)
- Employee management (CRUD)
- Recruitment module (job postings)
- Leave management (request/approve/reject)
- Attendance tracking with location
- Payroll management
- Company management (CRUD with logo upload via multer, short code for unique login URLs)
- Access Control page: map Orchestrators, AI Agents, Pages, and Sections to roles/users (resource_access_mappings table, company-scoped); strict role-based sidebar filtering via /api/my-pages and /api/my-sections endpoints — platform users only see pages/sections explicitly assigned to their role (no mappings = hidden; super admins see all)
- Sub-Companies management (platform users can create/edit/delete subsidiary companies under their organization)
- Platform Users management (CRUD, password hashing, role assignment, hashcode generation, sub-company mapping)
- Roles management (CRUD with granular permissions)
- User hashcodes (SHA-256 per pay period, auto-generated on user creation)
- Data Handling Statement page (/data-handling)
- Announcements management (CRUD with publish action)
- Notifications management (CRUD with type filtering and read/unread status)
- Observability dashboard (uptime, module health, alerts, region distribution, revenue stats)
- Country payroll configuration (per-country tax/salary/deduction setup, publish/subscribe for platform users, copy functionality)
- Invoice management with templates (line items, auto-calc totals)
- Payment methods management (bank transfer, credit card, UPI, PayPal, wire, cheque)
- Account Statement page (invoices, transactions, usage/cost/credit details, credit notes)
- Credit top-up via Pay Now page (/pay-now) — enter amount, select payment method, adds credit transaction; header shows warning when negative/over-limit
- Auto Pay management (/auto-pay) — enable/disable autopay, SmartTopup with configurable threshold, low credit notifications, add/manage credit/debit cards with brand selection, set primary card, actions dropdown (set primary, remove)
- Credit limit per company (companies.credit_limit column, default -$100) — super admin sets via company edit form; enforced via 402 response on AI page generation, workflow generation, workflow execution
- Daily usage-based credit deductions (automated scheduler runs on startup + hourly; per-company charges for platform fee, active users, employees, workflows, AI agents, storage; idempotent via referenceId per day)
- Usage Details page (/billing/usage-details) with real-time cost breakdown, daily deduction history, and monthly totals
- Infra Credit Details page (/billing/infra-credits) with live balance, credit/debit history from account transactions
- Customer Profile page (view/edit company profile with logo upload)
- Stripe payment processing integration (products, prices, customers, subscriptions, payment intents, balance)
- Helpdesk with AI-powered ticket management
- AI-powered pay calculation engine generator (generates tax structure, salary components, deductions, statutory requirements per country; prompt-based creation with optional document import via /api/country-payroll/generate-from-prompt)
- Salary calculator with full breakdown (earnings, deductions, tax, employer contributions, annual projection)
- Email Service configuration (SMTP/provider setup with Gmail, Outlook, SES, SendGrid, Mailgun presets; test email sending)
- AI Agents system (configurable AI agents per HR module, orchestrator workflows chaining agents, execution logs with filters/stats, AI-powered batch agent generation from natural language prompts, dynamic module/category management via ai_agent_modules table)
- AI Agent Orchestrator with Supervisor (Coordinator) pattern:
  - Three orchestration types: Sequential, Supervisor, Parallel
  - AI-powered workflow generation from natural language prompts (POST /api/ai-workflows/generate)
  - Step reordering with move up/down buttons in the workflow editor
  - Supervisor mode: task decomposition, specialist agent delegation, progress monitoring, result aggregation
  - Error handling with configurable retry (exponential backoff), error escalation policies (stop/skip/retry-then-skip)
  - Human-in-the-loop review for high-stakes HR decisions (approve/reject with notes)
  - State management with JSONB snapshots across workflow steps
  - Per-step config: agent role labels (Data Fetcher, Analyzer, Validator, etc.), retry toggles, human approval flags
  - Stop execution feature (POST /api/ai-execution-logs/:id/stop) to halt running/pending_review executions and their child steps
  - Execution history with linked parent/child logs via parentLogId
- Custom Pages builder (/custom-pages):
  - AI-powered page generation from natural language prompts (POST /api/custom-pages/generate)
  - Multiple source types: AI prompt, copy/paste, screenshot description, Figma description
  - Page types: Interface (forms/actions) and Report (tables/stats)
  - Visual page preview with form fields, tables, stat cards, action buttons, charts
  - Event bindings: link buttons/fields to AI Agents or Orchestrator workflows
  - Publish/unpublish workflow for page deployment
  - Menu section assignment (Main, Administration, Finance, Support, Operations, Configuration)
  - JSON content editor for advanced customization
  - DB table: custom_pages (id, name, slug, description, page_type, menu_section, menu_icon, content JSONB, event_bindings JSONB, publish_status, source_type, section_id, created_at, updated_at)
  - Architecture info panel showing design principles (Modularity, State Management, Error Handling, Scalability, Deployment)
  - Resume workflow after human review completion
- Page Sections (/page-sections):
  - CRUD management for organizing custom pages into sidebar sections
  - DB table: page_sections (id, name, slug, description, icon, sort_order, status, created_at, updated_at)
  - Pages can be assigned to sections via Section dropdown in the page editor
  - Published pages grouped by their assigned section in sidebar; unsectioned pages fall under "Custom Pages"
  - Only active sections with assigned published pages appear in sidebar
- Orchestrator publish/pause system (super admin publishes/pauses workflows; platform users see only published workflows and can subscribe/unsubscribe/copy)
- Orchestrator-to-Role mapping (platform users can map subscribed/local orchestrators to roles)

## Data Security Guardrails
- All API response bodies are redacted from logs (`[REDACTED - sensitive data]`)
- Only HTTP method, path, status code, and duration are logged
- No request payloads, uploaded file contents, or API payloads in logs
- No PII, client identifiers, or sensitive data in console.log
- No temporary CSV/JSON files or debug prints of raw records
- Error handler logs only error code and path, never stack traces with PII
- Dashboard stats endpoint returns only anonymized aggregates
- Recent leaves in dashboard are sanitized (no employee IDs)
- Data Handling Statement published at /api/data-handling-statement and /data-handling page
- Session-based auth with PostgreSQL session store, secure cookies in production

## Login & Registration
- Super Admin URL: /super-admin (existing login page, unchanged)
- Email: superadmin@example.com / Password: password123
- Platform User URL: /{shortCode} (e.g., /hfactor) — redesigned with login/register tabs
  - Login: existing platform users sign in with email/password
  - Register: new users self-register (name, email, password, designation, mobile number, organisation name, short code); creates new company + platform_user
  - Registration auto-assigns "Administrator" role with full permissions; newly registered user sees only their own organisation's data
  - Registration triggers AI Onboarding Co-Pilot (SSE streaming chat via POST /api/auth/onboard-chat, session-authenticated)
  - POST /api/auth/register — validates inputs, hashes password (bcrypt), creates company + platform_user + admin role assignment, auto-logs-in
  - GET /api/auth/check-shortcode/:code — real-time short code availability check with debounced frontend validation

## File Structure
- `shared/schema.ts` - All database schemas and types
- `server/index.ts` - Express app with Stripe init, webhook route (before JSON middleware), redacted logging
- `server/routes.ts` - API endpoints with session auth + Stripe payment routes + data handling statement
- `server/storage.ts` - Database storage layer (DatabaseStorage)
- `server/db.ts` - PostgreSQL connection
- `server/seed.ts` - Seed data for demo
- `server/stripeClient.ts` - Stripe client (via Replit connectors), StripeSync singleton
- `server/webhookHandlers.ts` - Stripe webhook processing
- `client/src/App.tsx` - Main app with routing and auth
- `client/src/lib/auth.tsx` - Auth context provider
- `client/src/components/app-sidebar.tsx` - Navigation sidebar with Main, Administration, Support, Notifications, Finance, Operations, Configuration, and Compliance sections
- `client/src/pages/` - All page components (dashboard, employees, leave, attendance, recruitment, payroll, login, data-handling, companies, sub-companies, roles, platform-users, announcements, notifications, observability, country-payroll, invoicing, payment-methods, account-statement, customer-profile, helpdesk, email-service, ai-agents, orchestrator, execution-logs, billing-invoices, billing-infra-credits, billing-usage-details, pay-now, auto-pay)
- Auto-invoice generation: `generatePeriodicInvoices()` runs on startup + hourly; generates invoices every 30 days from company registration date; aggregates debit transactions for each billing period; 18% tax applied; invoice numbers: AHR/{FY}/{YYYY-MM}/{seq}; idempotent via billingKey deduplication

## Database Tables
- users, employees, leave_requests, attendance, job_postings, payroll_records
- companies (with parent_company_id for sub-companies), roles, platform_users, user_roles, user_hashcodes
- announcements, country_payroll_configs (with publish_status), payroll_config_subscriptions
- invoice_templates, invoices, payment_methods, platform_alerts
- helpdesk_tickets, helpdesk_messages, conversations, messages, email_configs
- ai_agents, ai_orchestrator_workflows, ai_execution_logs, workflow_subscriptions
- orchestrator_role_mappings, notifications, account_transactions
- autopay_cards, autopay_settings, credit_notes, command_centre_alerts
- employee_pay_components (per-employee pay components + effective date/month/year, isActive flag)
- pay_transactions (one per employee per pay cycle: grossEarnings, totalDeductions, netPay, status, transactionType: salary|reimbursement|adhoc_payment|full_and_final); partial unique index on (company_id, employee_id, pay_month, pay_year) WHERE transaction_type='salary'
- pay_items (one per component per transaction: actualAmount, arrearAmount, prorataAmount, lopAmount, revokeLopAmount, adjustment, earnedAmount)
- earnedAmount formula: actual + arrear + prorata - lop + revokeLop +/- adjustment
- integrations (integration registry: name, baseUrl, authType, authConfig, method, endpoint, headers, payloadSchema, responseSchema, mappingConfig)
- integration_logs (audit log of all API calls: requestUrl, requestMethod, requestHeaders, requestPayload, responseStatus, responseBody, executionTimeMs)
- stripe.* (auto-managed by stripe-replit-sync: products, prices, customers, subscriptions, payment_intents, etc.)

## Important Notes
- Use direct SQL (executeSql) for schema changes — drizzle db:push prompts interactively and fails in non-TTY
- multer installed for file uploads; logo files saved to client/public/uploads
- Platform user passwords hashed with bcryptjs (10 rounds); never returned in API responses
- apiRequest(method, url, data) — 3 params, not fetch-style
- Sensitive API paths are redacted in logs
- Stripe webhook route MUST be registered BEFORE express.json() middleware (in index.ts)
- Stripe data lives in `stripe.*` schema — never INSERT/UPDATE/DELETE directly, use Stripe API
- Companies table has stripe_customer_id and stripe_subscription_id columns for linking to Stripe
- `normalizePlatformUser()` in routes.ts adds `_isPlatformUser: true` and `companyId`; frontend uses `(user as any)._isPlatformUser` for access control
- `getSessionCompanyId(req)` returns null for super admins, companyId for platform users
- SUPER_ADMIN_ONLY_URLS: ["/companies", "/observability"] in both App.tsx and app-sidebar.tsx (data-handling is accessible to all users)
