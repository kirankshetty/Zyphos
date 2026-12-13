import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, boolean, timestamp, date, decimal, numeric, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  role: text("role").notNull().default("admin"),
  avatarUrl: text("avatar_url"),
  isActive: boolean("is_active").notNull().default(true),
});

export const companies = pgTable("companies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orgName: text("org_name").notNull(),
  orgType: text("org_type").notNull(),
  shortCode: text("short_code").unique(),
  address: text("address").notNull(),
  country: text("country").notNull(),
  state: text("state").notNull(),
  city: text("city").notNull(),
  postalCode: text("postal_code").notNull(),
  companyProfile: text("company_profile"),
  clientContact: text("client_contact"),
  emailId: text("email_id").notNull(),
  contactNumber: text("contact_number"),
  gstNumber: text("gst_number"),
  companyLogoUrl: text("company_logo_url"),
  url: text("url"),
  customerType: text("customer_type").notNull().default("trial"),
  billingSpoc: text("billing_spoc"),
  billingAddress: text("billing_address"),
  shipToAddress: text("ship_to_address"),
  currency: text("currency").notNull().default("INR"),
  creditsBased: boolean("credits_based").notNull().default(false),
  pauseBilling: boolean("pause_billing").notNull().default(false),
  creditLimit: decimal("credit_limit", { precision: 10, scale: 2 }).notNull().default("-100.00"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  parentCompanyId: varchar("parent_company_id"),
  status: text("status").notNull().default("active"),
  themeSettings: jsonb("theme_settings"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const roles = pgTable("roles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  description: text("description"),
  permissions: text("permissions").array(),
  status: text("status").notNull().default("active"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const platformUsers = pgTable("platform_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  designation: text("designation").notNull(),
  emailId: text("email_id").notNull().unique(),
  mobileNumber: text("mobile_number"),
  location: text("location"),
  password: text("password").notNull(),
  status: text("status").notNull().default("active"),
  companyId: varchar("company_id"),
  subCompanyId: varchar("sub_company_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const userRoles = pgTable("user_roles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  roleId: varchar("role_id").notNull(),
});

export const userHashcodes = pgTable("user_hashcodes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  payPeriod: text("pay_period").notNull(),
  year: integer("year").notNull(),
  hashcode: text("hashcode").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const employees = pgTable("employees", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  employeeId: text("employee_id").notNull().unique(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  department: text("department").notNull(),
  designation: text("designation").notNull(),
  employmentType: text("employment_type").notNull().default("full-time"),
  status: text("status").notNull().default("active"),
  joinDate: date("join_date").notNull(),
  salary: decimal("salary", { precision: 12, scale: 2 }).notNull(),
  avatarUrl: text("avatar_url"),
  location: text("location"),
  managerId: varchar("manager_id"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
  // Extended profile fields
  dateOfBirth: date("date_of_birth"),
  gender: text("gender"),
  pan: text("pan"),
  aadhaar: text("aadhaar"),
  uan: text("uan"),
  fatherName: text("father_name"),
  bloodGroup: text("blood_group"),
  grade: text("grade"),
  presentAddress: text("present_address"),
  permanentAddress: text("permanent_address"),
  cityState: text("city_state"),
  nationality: text("nationality"),
  // Bank details
  accountHolderName: text("account_holder_name"),
  bankName: text("bank_name"),
  bankAccount: text("bank_account"),
  ifscCode: text("ifsc_code"),
});

export const leaveRequests = pgTable("leave_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  employeeId: varchar("employee_id").notNull(),
  leaveType: text("leave_type").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  reason: text("reason"),
  status: text("status").notNull().default("pending"),
  companyId: varchar("company_id"),
  appliedAt: timestamp("applied_at").defaultNow(),
});

export const attendance = pgTable("attendance", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  employeeId: varchar("employee_id").notNull(),
  date: date("date").notNull(),
  checkIn: text("check_in"),
  checkOut: text("check_out"),
  status: text("status").notNull().default("present"),
  location: text("location"),
  shift: text("shift"),
  hoursWorked: decimal("hours_worked", { precision: 4, scale: 2 }),
  companyId: varchar("company_id"),
});

export const jobPostings = pgTable("job_postings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  department: text("department").notNull(),
  location: text("location").notNull(),
  employmentType: text("employment_type").notNull(),
  description: text("description").notNull(),
  requirements: text("requirements"),
  salaryMin: decimal("salary_min", { precision: 12, scale: 2 }),
  salaryMax: decimal("salary_max", { precision: 12, scale: 2 }),
  status: text("status").notNull().default("open"),
  applicantCount: integer("applicant_count").notNull().default(0),
  companyId: varchar("company_id"),
  postedAt: timestamp("posted_at").defaultNow(),
});

export const payrollRecords = pgTable("payroll_records", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  employeeId: varchar("employee_id").notNull(),
  month: text("month").notNull(),
  year: integer("year").notNull(),
  basicSalary: decimal("basic_salary", { precision: 12, scale: 2 }).notNull(),
  deductions: decimal("deductions", { precision: 12, scale: 2 }).notNull().default("0"),
  bonus: decimal("bonus", { precision: 12, scale: 2 }).notNull().default("0"),
  netSalary: decimal("net_salary", { precision: 12, scale: 2 }).notNull(),
  status: text("status").notNull().default("pending"),
  companyId: varchar("company_id"),
  paidAt: timestamp("paid_at"),
});

export const announcements = pgTable("announcements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  message: text("message").notNull(),
  priority: text("priority").notNull().default("medium"),
  targetAudience: text("target_audience").notNull().default("all"),
  status: text("status").notNull().default("draft"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
  publishedAt: timestamp("published_at"),
});

export const countryPayrollConfigs = pgTable("country_payroll_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  countryCode: text("country_code").notNull(),
  countryName: text("country_name").notNull(),
  currency: text("currency").default(""),
  taxStructure: jsonb("tax_structure").notNull().default({}),
  salaryComponents: jsonb("salary_components").notNull().default([]),
  deductions: jsonb("deductions").notNull().default([]),
  statutoryRequirements: jsonb("statutory_requirements").notNull().default([]),
  fiscalYearStart: text("fiscal_year_start").default("January"),
  payFrequency: text("pay_frequency").notNull().default("monthly"),
  status: text("status").notNull().default("active"),
  publishStatus: text("publish_status").notNull().default("draft"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const payrollConfigSubscriptions = pgTable("payroll_config_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  configId: varchar("config_id").notNull(),
  companyId: varchar("company_id").notNull(),
  subscribedAt: timestamp("subscribed_at").defaultNow(),
});

export const invoiceTemplates = pgTable("invoice_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  layout: jsonb("layout").notNull().default({}),
  headerText: text("header_text"),
  footerText: text("footer_text"),
  isDefault: boolean("is_default").notNull().default(false),
  status: text("status").notNull().default("active"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const invoices = pgTable("invoices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceNumber: text("invoice_number").notNull().unique(),
  companyId: varchar("company_id"),
  templateId: varchar("template_id"),
  items: jsonb("items").notNull().default([]),
  subtotal: decimal("subtotal", { precision: 12, scale: 2 }).notNull().default("0"),
  taxRate: decimal("tax_rate", { precision: 5, scale: 2 }).notNull().default("0"),
  taxAmount: decimal("tax_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  discount: decimal("discount", { precision: 12, scale: 2 }).notNull().default("0"),
  totalAmount: decimal("total_amount", { precision: 12, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("INR"),
  dueDate: date("due_date").notNull(),
  notes: text("notes"),
  status: text("status").notNull().default("draft"),
  createdAt: timestamp("created_at").defaultNow(),
  paidAt: timestamp("paid_at"),
});

export const paymentMethods = pgTable("payment_methods", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  type: text("type").notNull(),
  provider: text("provider"),
  accountDetails: jsonb("account_details").notNull().default({}),
  isDefault: boolean("is_default").notNull().default(false),
  supportedCurrencies: text("supported_currencies").array(),
  status: text("status").notNull().default("active"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const platformAlerts = pgTable("platform_alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(),
  severity: text("severity").notNull().default("info"),
  title: text("title").notNull(),
  message: text("message").notNull(),
  module: text("module"),
  region: text("region"),
  isResolved: boolean("is_resolved").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
});

export const insertUserSchema = createInsertSchema(users).omit({ id: true });
export const insertCompanySchema = createInsertSchema(companies).omit({ id: true, createdAt: true });
export const insertRoleSchema = createInsertSchema(roles).omit({ id: true, createdAt: true });
export const insertPlatformUserSchema = createInsertSchema(platformUsers).omit({ id: true, createdAt: true });
export const insertUserRoleSchema = createInsertSchema(userRoles).omit({ id: true });
export const insertUserHashcodeSchema = createInsertSchema(userHashcodes).omit({ id: true, createdAt: true });
export const insertEmployeeSchema = createInsertSchema(employees).omit({ id: true, createdAt: true });
export const insertLeaveRequestSchema = createInsertSchema(leaveRequests).omit({ id: true, appliedAt: true });
export const insertAttendanceSchema = createInsertSchema(attendance).omit({ id: true });
export const insertJobPostingSchema = createInsertSchema(jobPostings).omit({ id: true, postedAt: true });
export const insertPayrollRecordSchema = createInsertSchema(payrollRecords).omit({ id: true, paidAt: true });
export const insertAnnouncementSchema = createInsertSchema(announcements).omit({ id: true, createdAt: true, publishedAt: true });
export const insertCountryPayrollConfigSchema = createInsertSchema(countryPayrollConfigs).omit({ id: true, createdAt: true });
export const insertInvoiceTemplateSchema = createInsertSchema(invoiceTemplates).omit({ id: true, createdAt: true });
export const insertInvoiceSchema = createInsertSchema(invoices).omit({ id: true, createdAt: true, paidAt: true });
export const insertPaymentMethodSchema = createInsertSchema(paymentMethods).omit({ id: true, createdAt: true });
export const insertPlatformAlertSchema = createInsertSchema(platformAlerts).omit({ id: true, createdAt: true, resolvedAt: true });

export const helpdeskTickets = pgTable("helpdesk_tickets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ticketNumber: varchar("ticket_number").notNull().unique(),
  subject: text("subject").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull().default("general"),
  priority: text("priority").notNull().default("medium"),
  status: text("status").notNull().default("open"),
  raisedBy: text("raised_by").notNull(),
  raisedByEmail: text("raised_by_email"),
  companyId: varchar("company_id"),
  assignedTo: text("assigned_to"),
  tags: text("tags").array(),
  isAiHandled: boolean("is_ai_handled").notNull().default(false),
  satisfactionRating: integer("satisfaction_rating"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
  closedAt: timestamp("closed_at"),
});

export const helpdeskMessages = pgTable("helpdesk_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ticketId: varchar("ticket_id").notNull(),
  senderType: text("sender_type").notNull().default("user"),
  senderName: text("sender_name").notNull(),
  message: text("message").notNull(),
  isAiResponse: boolean("is_ai_response").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const emailConfigs = pgTable("email_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  provider: text("provider").notNull().default("smtp"),
  host: text("host").notNull(),
  port: integer("port").notNull().default(587),
  username: text("username").notNull(),
  password: text("password").notNull(),
  encryption: text("encryption").notNull().default("tls"),
  fromName: text("from_name").notNull(),
  fromEmail: text("from_email").notNull(),
  replyToEmail: text("reply_to_email"),
  isDefault: boolean("is_default").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const aiAgentModules = pgTable("ai_agent_modules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  value: text("value").notNull().unique(),
  category: text("category").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const aiAgents = pgTable("ai_agents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  module: text("module").notNull(),
  description: text("description"),
  model: text("model").notNull().default("platform:standard"),
  systemPrompt: text("system_prompt"),
  tools: jsonb("tools").notNull().default([]),
  temperature: decimal("temperature", { precision: 3, scale: 2 }).notNull().default("0.7"),
  maxTokens: integer("max_tokens").notNull().default(2048),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const aiOrchestratorWorkflows = pgTable("ai_orchestrator_workflows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  triggerType: text("trigger_type").notNull().default("manual"),
  steps: jsonb("steps").notNull().default([]),
  isActive: boolean("is_active").notNull().default(true),
  publishStatus: text("publish_status").notNull().default("draft"),
  companyId: varchar("company_id"),
  orchestrationType: text("orchestration_type").notNull().default("sequential"),
  supervisorConfig: jsonb("supervisor_config").default({}),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const workflowSubscriptions = pgTable("workflow_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workflowId: varchar("workflow_id").notNull(),
  companyId: varchar("company_id").notNull(),
  subscribedAt: timestamp("subscribed_at").defaultNow(),
});

export const aiExecutionLogs = pgTable("ai_execution_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  agentId: varchar("agent_id"),
  workflowId: varchar("workflow_id"),
  agentName: text("agent_name").notNull(),
  module: text("module").notNull(),
  action: text("action").notNull(),
  status: text("status").notNull().default("running"),
  input: jsonb("input").notNull().default({}),
  output: jsonb("output"),
  errorMessage: text("error_message"),
  durationMs: integer("duration_ms"),
  triggeredBy: text("triggered_by").notNull().default("manual"),
  parentLogId: varchar("parent_log_id"),
  retryCount: integer("retry_count").notNull().default(0),
  stepIndex: integer("step_index"),
  state: jsonb("state"),
  requiresHumanReview: boolean("requires_human_review").notNull().default(false),
  humanReviewStatus: text("human_review_status"),
  humanReviewNotes: text("human_review_notes"),
  companyId: varchar("company_id"),
  startedAt: timestamp("started_at").defaultNow(),
  completedAt: timestamp("completed_at"),
});

export const orchestratorRoleMappings = pgTable("orchestrator_role_mappings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workflowId: varchar("workflow_id").notNull(),
  roleId: varchar("role_id").notNull(),
  companyId: varchar("company_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const resourceAccessMappings = pgTable("resource_access_mappings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  resourceType: text("resource_type").notNull(),
  resourceId: varchar("resource_id").notNull(),
  targetType: text("target_type").notNull(),
  targetId: varchar("target_id").notNull(),
  companyId: varchar("company_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const notifications = pgTable("notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  message: text("message").notNull(),
  type: text("type").notNull().default("info"),
  companyId: varchar("company_id"),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const accountTransactions = pgTable("account_transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  type: text("type").notNull(),
  description: text("description").notNull(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("INR"),
  referenceId: varchar("reference_id"),
  status: text("status").notNull().default("completed"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const customPages = pgTable("custom_pages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  pageType: text("page_type").notNull().default("interface"),
  menuSection: text("menu_section").notNull().default("Main"),
  menuIcon: text("menu_icon").default("FileText"),
  content: jsonb("content").notNull().default({}),
  eventBindings: jsonb("event_bindings").notNull().default([]),
  publishStatus: text("publish_status").notNull().default("draft"),
  sourceType: text("source_type").default("prompt"),
  generationPrompt: text("generation_prompt"),
  sectionId: varchar("section_id"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const pageSections = pgTable("page_sections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  icon: text("icon").default("Folder"),
  sortOrder: integer("sort_order").notNull().default(0),
  status: text("status").notNull().default("active"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const autopayCards = pgTable("autopay_cards", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  cardType: text("card_type").notNull().default("credit"),
  cardBrand: text("card_brand").notNull().default("visa"),
  cardHolderName: text("card_holder_name").notNull(),
  cardLastFour: text("card_last_four").notNull(),
  cardExpiryMonth: integer("card_expiry_month").notNull(),
  cardExpiryYear: integer("card_expiry_year").notNull(),
  paymentGateway: text("payment_gateway").notNull().default("none"),
  isPrimary: boolean("is_primary").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const autopaySettings = pgTable("autopay_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull().unique(),
  autopayEnabled: boolean("autopay_enabled").notNull().default(false),
  smartTopupEnabled: boolean("smart_topup_enabled").notNull().default(false),
  topupThreshold: decimal("topup_threshold", { precision: 12, scale: 2 }).notNull().default("100.00"),
  lowCreditNotification: boolean("low_credit_notification").notNull().default(false),
  primaryCardId: varchar("primary_card_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertAutopayCardSchema = createInsertSchema(autopayCards).omit({ id: true, createdAt: true, updatedAt: true });
export const creditNotes = pgTable("credit_notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  creditNoteNumber: text("credit_note_number").notNull().unique(),
  companyId: varchar("company_id").notNull(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("USD"),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("issued"),
  appliedToInvoice: varchar("applied_to_invoice"),
  appliedAt: timestamp("applied_at"),
  issuedBy: text("issued_by"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCreditNoteSchema = createInsertSchema(creditNotes).omit({ id: true, createdAt: true, appliedAt: true });
export type CreditNote = typeof creditNotes.$inferSelect;
export type InsertCreditNote = z.infer<typeof insertCreditNoteSchema>;

export const commandCentreAlerts = pgTable("command_centre_alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  agentId: varchar("agent_id"),
  workflowId: varchar("workflow_id"),
  executionLogId: varchar("execution_log_id"),
  severity: text("severity").notNull().default("P3"),
  title: text("title").notNull(),
  description: text("description"),
  category: text("category").notNull().default("error"),
  status: text("status").notNull().default("open"),
  channel: text("channel").notNull().default("dashboard"),
  traceId: varchar("trace_id"),
  inputSample: jsonb("input_sample"),
  outputSample: jsonb("output_sample"),
  metadata: jsonb("metadata").default({}),
  suppressedUntil: timestamp("suppressed_until"),
  escalatedAt: timestamp("escalated_at"),
  acknowledgedAt: timestamp("acknowledged_at"),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCommandCentreAlertSchema = createInsertSchema(commandCentreAlerts).omit({ id: true, createdAt: true, escalatedAt: true, acknowledgedAt: true, resolvedAt: true });
export type CommandCentreAlert = typeof commandCentreAlerts.$inferSelect;
export type InsertCommandCentreAlert = z.infer<typeof insertCommandCentreAlertSchema>;

export const insertAutopaySettingsSchema = createInsertSchema(autopaySettings).omit({ id: true, createdAt: true, updatedAt: true });

export const insertPageSectionSchema = createInsertSchema(pageSections).omit({ id: true, createdAt: true, updatedAt: true });
export type PageSection = typeof pageSections.$inferSelect;
export type InsertPageSection = z.infer<typeof insertPageSectionSchema>;

export const customPageSectionData = pgTable("custom_page_section_data", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  pageId: varchar("page_id").notNull(),
  sectionId: varchar("section_id").notNull(),
  companyId: varchar("company_id"),
  data: jsonb("data").notNull().default([]),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCustomPageSectionDataSchema = createInsertSchema(customPageSectionData).omit({ id: true, updatedAt: true });

export const insertCustomPageSchema = createInsertSchema(customPages).omit({ id: true, createdAt: true, updatedAt: true });

export const insertOrchestratorRoleMappingSchema = createInsertSchema(orchestratorRoleMappings).omit({ id: true, createdAt: true });
export const insertResourceAccessMappingSchema = createInsertSchema(resourceAccessMappings).omit({ id: true, createdAt: true });

export const salaryAdvances = pgTable("salary_advances", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  employeeId: varchar("employee_id").notNull(),
  companyId: varchar("company_id"),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  reason: text("reason"),
  status: text("status").notNull().default("approved"),
  requestedAt: timestamp("requested_at").defaultNow(),
  processedAt: timestamp("processed_at"),
});
export const insertSalaryAdvanceSchema = createInsertSchema(salaryAdvances).omit({ id: true, requestedAt: true });

export const payrollAdjustments = pgTable("payroll_adjustments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  employeeId: varchar("employee_id").notNull(),
  companyId: varchar("company_id"),
  adjustmentType: text("adjustment_type").notNull(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  description: text("description"),
  month: text("month"),
  year: integer("year"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertPayrollAdjustmentSchema = createInsertSchema(payrollAdjustments).omit({ id: true, createdAt: true });
export const insertNotificationSchema = createInsertSchema(notifications).omit({ id: true, createdAt: true });
export const insertAccountTransactionSchema = createInsertSchema(accountTransactions).omit({ id: true, createdAt: true });

export const insertHelpdeskTicketSchema = createInsertSchema(helpdeskTickets).omit({ id: true, createdAt: true, updatedAt: true, resolvedAt: true, closedAt: true });
export const insertHelpdeskMessageSchema = createInsertSchema(helpdeskMessages).omit({ id: true, createdAt: true });
export const insertEmailConfigSchema = createInsertSchema(emailConfigs).omit({ id: true, createdAt: true, updatedAt: true });
export const insertAiAgentModuleSchema = createInsertSchema(aiAgentModules).omit({ id: true, createdAt: true });
export const insertAiAgentSchema = createInsertSchema(aiAgents).omit({ id: true, createdAt: true, updatedAt: true });
export const insertAiOrchestratorWorkflowSchema = createInsertSchema(aiOrchestratorWorkflows).omit({ id: true, createdAt: true, updatedAt: true });
export const insertAiExecutionLogSchema = createInsertSchema(aiExecutionLogs).omit({ id: true, startedAt: true, completedAt: true });
export const insertWorkflowSubscriptionSchema = createInsertSchema(workflowSubscriptions).omit({ id: true, subscribedAt: true });
export const insertPayrollConfigSubscriptionSchema = createInsertSchema(payrollConfigSubscriptions).omit({ id: true, subscribedAt: true });

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  shortCode: z.string().optional(),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type InsertCompany = z.infer<typeof insertCompanySchema>;
export type Company = typeof companies.$inferSelect;
export type InsertRole = z.infer<typeof insertRoleSchema>;
export type Role = typeof roles.$inferSelect;
export type InsertPlatformUser = z.infer<typeof insertPlatformUserSchema>;
export type PlatformUser = typeof platformUsers.$inferSelect;
export type InsertUserRole = z.infer<typeof insertUserRoleSchema>;
export type UserRole = typeof userRoles.$inferSelect;
export type InsertUserHashcode = z.infer<typeof insertUserHashcodeSchema>;
export type UserHashcode = typeof userHashcodes.$inferSelect;
export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;
export type Employee = typeof employees.$inferSelect;
export type InsertLeaveRequest = z.infer<typeof insertLeaveRequestSchema>;
export type LeaveRequest = typeof leaveRequests.$inferSelect;
export type InsertAttendance = z.infer<typeof insertAttendanceSchema>;
export type Attendance = typeof attendance.$inferSelect;
export type InsertJobPosting = z.infer<typeof insertJobPostingSchema>;
export type JobPosting = typeof jobPostings.$inferSelect;
export type InsertPayrollRecord = z.infer<typeof insertPayrollRecordSchema>;
export type PayrollRecord = typeof payrollRecords.$inferSelect;
export type InsertAnnouncement = z.infer<typeof insertAnnouncementSchema>;
export type Announcement = typeof announcements.$inferSelect;
export type InsertCountryPayrollConfig = z.infer<typeof insertCountryPayrollConfigSchema>;
export type CountryPayrollConfig = typeof countryPayrollConfigs.$inferSelect;
export type InsertInvoiceTemplate = z.infer<typeof insertInvoiceTemplateSchema>;
export type InvoiceTemplate = typeof invoiceTemplates.$inferSelect;
export type InsertInvoice = z.infer<typeof insertInvoiceSchema>;
export type Invoice = typeof invoices.$inferSelect;
export type InsertPaymentMethod = z.infer<typeof insertPaymentMethodSchema>;
export type PaymentMethod = typeof paymentMethods.$inferSelect;
export type InsertPlatformAlert = z.infer<typeof insertPlatformAlertSchema>;
export type PlatformAlert = typeof platformAlerts.$inferSelect;
export type InsertHelpdeskTicket = z.infer<typeof insertHelpdeskTicketSchema>;
export type HelpdeskTicket = typeof helpdeskTickets.$inferSelect;
export type InsertHelpdeskMessage = z.infer<typeof insertHelpdeskMessageSchema>;
export type HelpdeskMessage = typeof helpdeskMessages.$inferSelect;
export type InsertEmailConfig = z.infer<typeof insertEmailConfigSchema>;
export type EmailConfig = typeof emailConfigs.$inferSelect;
export type InsertAiAgentModule = z.infer<typeof insertAiAgentModuleSchema>;
export type AiAgentModule = typeof aiAgentModules.$inferSelect;
export type InsertAiAgent = z.infer<typeof insertAiAgentSchema>;
export type AiAgent = typeof aiAgents.$inferSelect;
export type InsertAiOrchestratorWorkflow = z.infer<typeof insertAiOrchestratorWorkflowSchema>;
export type AiOrchestratorWorkflow = typeof aiOrchestratorWorkflows.$inferSelect;
export type InsertAiExecutionLog = z.infer<typeof insertAiExecutionLogSchema>;
export type AiExecutionLog = typeof aiExecutionLogs.$inferSelect;
export type InsertWorkflowSubscription = z.infer<typeof insertWorkflowSubscriptionSchema>;
export type WorkflowSubscription = typeof workflowSubscriptions.$inferSelect;
export type InsertPayrollConfigSubscription = z.infer<typeof insertPayrollConfigSubscriptionSchema>;
export type PayrollConfigSubscription = typeof payrollConfigSubscriptions.$inferSelect;
export type InsertOrchestratorRoleMapping = z.infer<typeof insertOrchestratorRoleMappingSchema>;
export type OrchestratorRoleMapping = typeof orchestratorRoleMappings.$inferSelect;
export type InsertNotification = z.infer<typeof insertNotificationSchema>;
export type Notification = typeof notifications.$inferSelect;
export type InsertAccountTransaction = z.infer<typeof insertAccountTransactionSchema>;
export type AccountTransaction = typeof accountTransactions.$inferSelect;
export type InsertCustomPage = z.infer<typeof insertCustomPageSchema>;
export type CustomPage = typeof customPages.$inferSelect;
export type InsertCustomPageSectionData = z.infer<typeof insertCustomPageSectionDataSchema>;
export type CustomPageSectionData = typeof customPageSectionData.$inferSelect;
export type InsertAutopayCard = z.infer<typeof insertAutopayCardSchema>;
export type AutopayCard = typeof autopayCards.$inferSelect;
export type InsertAutopaySettings = z.infer<typeof insertAutopaySettingsSchema>;
export type AutopaySettings = typeof autopaySettings.$inferSelect;
export type InsertResourceAccessMapping = z.infer<typeof insertResourceAccessMappingSchema>;
export type ResourceAccessMapping = typeof resourceAccessMappings.$inferSelect;
export type InsertSalaryAdvance = z.infer<typeof insertSalaryAdvanceSchema>;
export type SalaryAdvance = typeof salaryAdvances.$inferSelect;
export type InsertPayrollAdjustment = z.infer<typeof insertPayrollAdjustmentSchema>;
export type PayrollAdjustment = typeof payrollAdjustments.$inferSelect;
export type LoginData = z.infer<typeof loginSchema>;

export const documentTemplates = pgTable("document_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  fileType: text("file_type").notNull(),
  fileName: text("file_name").notNull(),
  fileUrl: text("file_url").notNull(),
  fileSize: integer("file_size").notNull().default(0),
  category: text("category"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertDocumentTemplateSchema = createInsertSchema(documentTemplates).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertDocumentTemplate = z.infer<typeof insertDocumentTemplateSchema>;
export type DocumentTemplate = typeof documentTemplates.$inferSelect;

export const commandCentreInstructions = pgTable("command_centre_instructions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull().unique(),
  instructions: text("instructions").notNull().default(""),
  updatedAt: timestamp("updated_at").defaultNow(),
  updatedBy: varchar("updated_by"),
});
export type CommandCentreInstructions = typeof commandCentreInstructions.$inferSelect;

// ─── Pay Components assigned to individual employees ────────────────────────
// Captures WHICH pay components apply to an employee and FROM WHEN they apply.
// Populated/updated by Super Admin when a payroll configuration is done.
export const employeePayComponents = pgTable("employee_pay_components", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  employeeId: varchar("employee_id").notNull(),
  configId: varchar("config_id"),                         // payroll config that sourced this component
  componentName: text("component_name").notNull(),
  componentType: text("component_type").notNull(),        // "earning" | "deduction" | "employer_contribution"
  calculationBasis: text("calculation_basis").notNull().default("percentage"), // "percentage" | "fixed"
  percentage: decimal("percentage", { precision: 7, scale: 4 }),
  fixedAmount: decimal("fixed_amount", { precision: 12, scale: 2 }),
  effectiveDate: date("effective_date").notNull(),        // ISO date string
  effectiveMonth: text("effective_month").notNull(),      // e.g., "March"
  effectiveYear: integer("effective_year").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  createdBy: varchar("created_by"),
});
export const insertEmployeePayComponentSchema = createInsertSchema(employeePayComponents).omit({ id: true, createdAt: true });
export type InsertEmployeePayComponent = z.infer<typeof insertEmployeePayComponentSchema>;
export type EmployeePayComponent = typeof employeePayComponents.$inferSelect;

// ─── Pay Transactions — one per employee per pay cycle ───────────────────────
// Created each time payroll is computed / processed for a pay period.
export const payTransactions = pgTable("pay_transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  employeeId: varchar("employee_id").notNull(),
  // Transaction type — determines uniqueness rules:
  // "salary"            → only ONE allowed per employee per pay cycle (enforced by partial unique index)
  // "reimbursement"     → multiple allowed per employee per pay cycle
  // "adhoc_payment"     → multiple allowed per employee per pay cycle
  // "full_and_final"    → multiple allowed per employee per pay cycle
  transactionType: text("transaction_type").notNull().default("salary"),
  payMonth: text("pay_month").notNull(),                  // e.g., "March"
  payYear: integer("pay_year").notNull(),
  payCycle: text("pay_cycle").notNull().default("monthly"), // "monthly" | "weekly" | etc.
  payPeriodStart: date("pay_period_start"),
  payPeriodEnd: date("pay_period_end"),
  grossEarnings: decimal("gross_earnings", { precision: 12, scale: 2 }).notNull().default("0"),
  totalDeductions: decimal("total_deductions", { precision: 12, scale: 2 }).notNull().default("0"),
  netPay: decimal("net_pay", { precision: 12, scale: 2 }).notNull().default("0"),
  status: text("status").notNull().default("draft"),      // "draft" | "computed" | "approved" | "paid"
  processedAt: timestamp("processed_at"),
  processedBy: varchar("processed_by"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertPayTransactionSchema = createInsertSchema(payTransactions).omit({ id: true, createdAt: true, processedAt: true });
export type InsertPayTransaction = z.infer<typeof insertPayTransactionSchema>;
export type PayTransaction = typeof payTransactions.$inferSelect;

// ─── Pay Items — one per pay component per pay transaction ────────────────────
// Stores the full amount breakdown for every component in a pay transaction.
// earnedAmount = actualAmount + arrearAmount + prorataAmount - lopAmount + revokeLopAmount +/- adjustment
export const payItems = pgTable("pay_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  payTransactionId: varchar("pay_transaction_id").notNull(),
  companyId: varchar("company_id").notNull(),
  employeeId: varchar("employee_id").notNull(),
  componentName: text("component_name").notNull(),
  componentType: text("component_type").notNull(),        // "earning" | "deduction" | "employer_contribution"
  actualAmount: decimal("actual_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  arrearAmount: decimal("arrear_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  prorataAmount: decimal("prorata_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  lopAmount: decimal("lop_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  revokeLopAmount: decimal("revoke_lop_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  adjustment: decimal("adjustment", { precision: 12, scale: 2 }).notNull().default("0"), // +ve or -ve
  earnedAmount: decimal("earned_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertPayItemSchema = createInsertSchema(payItems).omit({ id: true, createdAt: true });
export type InsertPayItem = z.infer<typeof insertPayItemSchema>;
export type PayItem = typeof payItems.$inferSelect;

export { conversations, messages } from "./models/chat";

// ─── Integrators ─────────────────────────────────────────────────────────────
// ── Pricing Config (singleton row, id always = 1) ────────────────────────────
export const pricingConfig = pgTable("pricing_config", {
  id: integer("id").primaryKey().default(1),
  costPerUser:            numeric("cost_per_user", { precision: 12, scale: 4 }).notNull().default("5.00"),
  costPerTransaction:     numeric("cost_per_transaction", { precision: 12, scale: 4 }).notNull().default("0.10"),
  costPerDocument:        numeric("cost_per_document", { precision: 12, scale: 4 }).notNull().default("0.05"),
  costPerGb:              numeric("cost_per_gb", { precision: 12, scale: 4 }).notNull().default("0.25"),
  costPer1kInputBasic:    numeric("cost_per_1k_input_basic", { precision: 12, scale: 6 }).notNull().default("0.001000"),
  costPer1kOutputBasic:   numeric("cost_per_1k_output_basic", { precision: 12, scale: 6 }).notNull().default("0.002000"),
  costPer1kInputAdvanced: numeric("cost_per_1k_input_advanced", { precision: 12, scale: 6 }).notNull().default("0.010000"),
  costPer1kOutputAdvanced:numeric("cost_per_1k_output_advanced", { precision: 12, scale: 6 }).notNull().default("0.030000"),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export const insertPricingConfigSchema = createInsertSchema(pricingConfig).omit({ id: true, updatedAt: true });
export type InsertPricingConfig = z.infer<typeof insertPricingConfigSchema>;
export type PricingConfig = typeof pricingConfig.$inferSelect;

export const integrationFolders = pgTable("integration_folders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  parentId: varchar("parent_id"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertIntegrationFolderSchema = createInsertSchema(integrationFolders).omit({ id: true, createdAt: true });
export type InsertIntegrationFolder = z.infer<typeof insertIntegrationFolderSchema>;
export type IntegrationFolder = typeof integrationFolders.$inferSelect;

export const integrations = pgTable("integrations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  baseUrl: text("base_url").notNull(),
  authType: text("auth_type").notNull().default("none"), // none | api_key | bearer | oauth2
  authConfig: jsonb("auth_config").$type<Record<string, any>>(),
  method: text("method").notNull().default("GET"),       // GET | POST | PUT | DELETE | PATCH
  endpoint: text("endpoint").notNull().default("/"),
  folderId: varchar("folder_id"),
  headers: jsonb("headers").$type<Record<string, string>>(),
  queryParams: jsonb("query_params").$type<Array<{ enabled: boolean; key: string; value: string; description: string }>>(),
  payloadSchema: jsonb("payload_schema").$type<any[]>(),  // array of field definitions
  responseSchema: jsonb("response_schema").$type<Record<string, any>>(),
  mappingConfig: jsonb("mapping_config").$type<any[]>(),  // field mappings
  status: text("status").notNull().default("active"),
  createdBy: text("created_by"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export const insertIntegrationSchema = createInsertSchema(integrations).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertIntegration = z.infer<typeof insertIntegrationSchema>;
export type Integration = typeof integrations.$inferSelect;

export const integrationLogs = pgTable("integration_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  integrationId: varchar("integration_id"),
  integrationName: text("integration_name"),
  requestUrl: text("request_url"),
  requestMethod: text("request_method"),
  requestHeaders: jsonb("request_headers").$type<Record<string, string>>(),
  requestPayload: jsonb("request_payload").$type<Record<string, any>>(),
  responseStatus: integer("response_status"),
  responseBody: jsonb("response_body").$type<Record<string, any>>(),
  responseError: text("response_error"),
  executionTimeMs: integer("execution_time_ms"),
  triggeredBy: text("triggered_by"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertIntegrationLogSchema = createInsertSchema(integrationLogs).omit({ id: true, createdAt: true });
export type InsertIntegrationLog = z.infer<typeof insertIntegrationLogSchema>;
export type IntegrationLog = typeof integrationLogs.$inferSelect;

// ─── Custom Apps (App Builder output) ────────────────────────────────────────
export const customApps = pgTable("custom_apps", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id"),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description"),
  icon: text("icon").default("AppWindow"),
  prompt: text("prompt"),
  agentIds: text("agent_ids").array().default([]),
  workflowIds: text("workflow_ids").array().default([]),
  pageIds: text("page_ids").array().default([]),
  integrationIds: text("integration_ids").array().default([]), // added at startup (runAppEmailMigration)
  accessibleTo: text("accessible_to").array().default([]),
  status: text("status").default("active"),
  createdBy: varchar("created_by"),
  enhanceHistory: text("enhance_history").array().default([]),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertCustomAppSchema = createInsertSchema(customApps).omit({ id: true, createdAt: true });
export type InsertCustomApp = z.infer<typeof insertCustomAppSchema>;
export type CustomApp = typeof customApps.$inferSelect;

// ─── Data Analytics ──────────────────────────────────────────────────────────
export const dataRepositories = pgTable("data_repositories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  dbType: text("db_type").notNull().default("postgresql"),
  connectionType: text("connection_type").notNull().default("connection_string"),
  connectionConfig: jsonb("connection_config").$type<Record<string, any>>(),
  integratorId: varchar("integrator_id"),
  status: text("status").notNull().default("pending"),
  scanLog: text("scan_log"),
  semanticContext: text("semantic_context"),
  queryGuardrails: jsonb("query_guardrails").$type<{ allowDestructive: boolean; allowedOps: string[] }>().default({ allowDestructive: false, allowedOps: ["SELECT"] }),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export const insertDataRepositorySchema = createInsertSchema(dataRepositories).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertDataRepository = z.infer<typeof insertDataRepositorySchema>;
export type DataRepository = typeof dataRepositories.$inferSelect;

export const dataRepositorySchemas = pgTable("data_repository_schemas", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  repositoryId: varchar("repository_id").notNull(),
  schemaName: text("schema_name").default("public"),
  tableName: text("table_name").notNull(),
  tableType: text("table_type").notNull().default("table"),
  columns: jsonb("columns").$type<Array<{ name: string; type: string; nullable: boolean; isPrimaryKey: boolean; isForeignKey: boolean; references?: string }>>().default([]),
  aiRelationships: jsonb("ai_relationships").$type<Array<{ relatedTable: string; relationshipType: string; joinColumn: string; relatedColumn: string; confidence: number; reasoning: string }>>().default([]),
  confirmedRelationships: jsonb("confirmed_relationships").$type<Array<{ relatedTable: string; relationshipType: string; joinColumn: string; relatedColumn: string }>>().default([]),
  isConfirmed: boolean("is_confirmed").default(false),
  isIncludedInLake: boolean("is_included_in_lake").default(true),
  rowEstimate: integer("row_estimate"),
  tableDescription: text("table_description"),
  columnDescriptions: jsonb("column_descriptions").$type<Record<string, string>>().default({}),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertDataRepositorySchemaItemSchema = createInsertSchema(dataRepositorySchemas).omit({ id: true, createdAt: true });
export type InsertDataRepositorySchemaItem = z.infer<typeof insertDataRepositorySchemaItemSchema>;
export type DataRepositorySchemaItem = typeof dataRepositorySchemas.$inferSelect;

export const dataLakes = pgTable("data_lakes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  repositoryId: varchar("repository_id").notNull().default(""),
  repositoryIds: jsonb("repository_ids").$type<string[]>().default([]),
  semanticLayerIds: jsonb("semantic_layer_ids").$type<string[]>().default([]),
  companyId: varchar("company_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  constructionPrompt: text("construction_prompt"),
  destinationDbType: text("destination_db_type").notNull().default("postgresql"),
  destinationConfig: jsonb("destination_config").$type<Record<string, any>>(),
  ddlScript: text("ddl_script"),
  tableMapping: jsonb("table_mapping").$type<Array<{ sourceTable: string; destinationTable: string; columns: string[] }>>().default([]),
  status: text("status").notNull().default("draft"),
  errorMessage: text("error_message"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export const insertDataLakeSchema = createInsertSchema(dataLakes).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertDataLake = z.infer<typeof insertDataLakeSchema>;
export type DataLake = typeof dataLakes.$inferSelect;

export const dataLakeSyncSchedules = pgTable("data_lake_sync_schedules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  lakeId: varchar("lake_id").notNull(),
  companyId: varchar("company_id").notNull(),
  frequency: text("frequency").notNull().default("daily"),
  cronExpression: text("cron_expression"),
  syncMode: text("sync_mode").notNull().default("incremental"),
  isActive: boolean("is_active").notNull().default(false),
  startTime: text("start_time"),
  startDate: text("start_date"),
  lastRunAt: timestamp("last_run_at"),
  lastRunStatus: text("last_run_status"),
  lastRunLog: text("last_run_log"),
  nextRunAt: timestamp("next_run_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export const insertDataLakeSyncScheduleSchema = createInsertSchema(dataLakeSyncSchedules).omit({ id: true, createdAt: true, updatedAt: true, lastRunAt: true, nextRunAt: true });
export type InsertDataLakeSyncSchedule = z.infer<typeof insertDataLakeSyncScheduleSchema>;
export type DataLakeSyncSchedule = typeof dataLakeSyncSchedules.$inferSelect;

export const dataInsightQueries = pgTable("data_insight_queries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  userId: varchar("user_id").notNull(),
  prompt: text("prompt").notNull(),
  isInScope: boolean("is_in_scope").notNull().default(true),
  scopeReason: text("scope_reason"),
  reposQueried: jsonb("repos_queried").$type<string[]>().default([]),
  sqlGenerated: jsonb("sql_generated").$type<Array<{ repoId: string; label: string; sql: string }>>().default([]),
  resultSummary: text("result_summary"),
  resultData: jsonb("result_data"),
  resultCards: jsonb("result_cards").$type<Array<{ title: string; value: string; detail?: string; trend?: string }>>().default([]),
  executionTimeMs: integer("execution_time_ms"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertDataInsightQuerySchema = createInsertSchema(dataInsightQueries).omit({ id: true, createdAt: true });
export type InsertDataInsightQuery = z.infer<typeof insertDataInsightQuerySchema>;
export type DataInsightQuery = typeof dataInsightQueries.$inferSelect;

export const insightReportSchedules = pgTable("insight_report_schedules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").notNull(),
  userId: varchar("user_id").notNull(),
  queryId: varchar("query_id").notNull(),
  name: varchar("name").notNull(),
  frequency: varchar("frequency").notNull().default("weekly"),
  recipients: jsonb("recipients").$type<string[]>().default([]),
  status: varchar("status").notNull().default("active"),
  lastRunAt: timestamp("last_run_at"),
  nextRunAt: timestamp("next_run_at"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertInsightReportScheduleSchema = createInsertSchema(insightReportSchedules).omit({ id: true, createdAt: true, lastRunAt: true });
export type InsertInsightReportSchedule = z.infer<typeof insertInsightReportScheduleSchema>;
export type InsightReportSchedule = typeof insightReportSchedules.$inferSelect;

export const dataSemanticEntities = pgTable("data_semantic_entities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  repositoryId: varchar("repository_id").notNull(),
  layerId: varchar("layer_id"),
  entityType: text("entity_type").notNull().default("business_entity"),
  entityName: text("entity_name").notNull(),
  businessName: text("business_name").notNull(),
  description: text("description"),
  sourceTables: jsonb("source_tables").$type<string[]>().default([]),
  columns: jsonb("columns").$type<Array<{ name: string; sourceTable: string; sourceColumn: string; type: string; description: string }>>().default([]),
  relationships: jsonb("relationships").$type<Array<{ relatedEntity: string; type: string; joinKeys: string[] }>>().default([]),
  starSchemaRole: text("star_schema_role"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertDataSemanticEntitySchema = createInsertSchema(dataSemanticEntities).omit({ id: true, createdAt: true });
export type InsertDataSemanticEntity = z.infer<typeof insertDataSemanticEntitySchema>;
export type DataSemanticEntity = typeof dataSemanticEntities.$inferSelect;

export const dataSemanticLayers = pgTable("data_semantic_layers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  repositoryId: varchar("repository_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  businessContext: text("business_context"),
  analyticalFocus: text("analytical_focus"),
  status: text("status").notNull().default("draft"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export const insertDataSemanticLayerSchema = createInsertSchema(dataSemanticLayers).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertDataSemanticLayer = z.infer<typeof insertDataSemanticLayerSchema>;
export type DataSemanticLayer = typeof dataSemanticLayers.$inferSelect;

export const registrationRequests = pgTable("registration_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  email: text("email").notNull(),
  company: text("company"),
  shortCode: text("short_code"),
  mobile: text("mobile"),
  designation: text("designation"),
  message: text("message"),
  status: text("status").notNull().default("pending"),
  setupToken: varchar("setup_token"),
  setupTokenExpiresAt: timestamp("setup_token_expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertRegistrationRequestSchema = createInsertSchema(registrationRequests).omit({ id: true, createdAt: true, status: true, setupToken: true, setupTokenExpiresAt: true });
export type InsertRegistrationRequest = z.infer<typeof insertRegistrationRequestSchema>;
export type RegistrationRequest = typeof registrationRequests.$inferSelect;

// ─── Self-Healing System ──────────────────────────────────────────────────
export const selfHealingRuns = pgTable("self_healing_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id"),
  startedAt: timestamp("started_at").defaultNow(),
  completedAt: timestamp("completed_at"),
  issueCount: integer("issue_count").notNull().default(0),
  status: text("status").notNull().default("running"), // running | completed | failed
  errorMessage: text("error_message"),
});
export const insertSelfHealingRunSchema = createInsertSchema(selfHealingRuns).omit({ id: true, startedAt: true });
export type InsertSelfHealingRun = z.infer<typeof insertSelfHealingRunSchema>;
export type SelfHealingRun = typeof selfHealingRuns.$inferSelect;

export const selfHealingIssues = pgTable("self_healing_issues", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  runId: varchar("run_id").notNull(),
  checkId: text("check_id").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  severity: text("severity").notNull().default("medium"),
  category: text("category").notNull().default("data_quality"),
  riskLevel: text("risk_level").notNull().default("safe"),
  affectedTarget: text("affected_target").notNull(),
  diagnosis: text("diagnosis").notNull(),
  proposedFix: text("proposed_fix").notNull(),
  fixSql: text("fix_sql"),
  fixPayload: jsonb("fix_payload"),
  estimatedImpact: text("estimated_impact").notNull(),
  requiresConfirmation: boolean("requires_confirmation").notNull().default(false),
  status: text("status").notNull().default("pending_review"), // pending_review | approved | fixing | verified | dismissed | failed
  approvedBy: varchar("approved_by"),
  approvedAt: timestamp("approved_at"),
  executedAt: timestamp("executed_at"),
  verifiedAt: timestamp("verified_at"),
  executedBy: varchar("executed_by"),
  resultMessage: text("result_message"),
  resultRowsAffected: integer("result_rows_affected"),
  companyId: varchar("company_id"),
  createdAt: timestamp("created_at").defaultNow(),
});
export const insertSelfHealingIssueSchema = createInsertSchema(selfHealingIssues).omit({ id: true, createdAt: true });
export type InsertSelfHealingIssue = z.infer<typeof insertSelfHealingIssueSchema>;
export type SelfHealingIssue = typeof selfHealingIssues.$inferSelect;
