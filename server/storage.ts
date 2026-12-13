import { eq, and, desc, asc, or, isNull, count, sql, lte } from "drizzle-orm";
import { db, pool } from "./db";
import {
  users, employees, leaveRequests, attendance, jobPostings, payrollRecords,
  companies, roles, platformUsers, userRoles, userHashcodes,
  announcements, countryPayrollConfigs, invoiceTemplates, invoices,
  paymentMethods, platformAlerts, helpdeskTickets, helpdeskMessages, emailConfigs,
  customPages, pageSections, aiAgentModules, aiAgents, aiOrchestratorWorkflows, aiExecutionLogs, workflowSubscriptions, payrollConfigSubscriptions,
  orchestratorRoleMappings, resourceAccessMappings, notifications, accountTransactions, autopayCards, autopaySettings, creditNotes, commandCentreAlerts, customPageSectionData,
  salaryAdvances, payrollAdjustments, commandCentreInstructions,
  employeePayComponents, payTransactions, payItems,
  pricingConfig,
  customApps,
  dataRepositories, dataRepositorySchemas, dataLakes, dataLakeSyncSchedules, dataInsightQueries, insightReportSchedules, dataSemanticEntities, dataSemanticLayers,
  selfHealingRuns, selfHealingIssues,
  type DataRepository, type InsertDataRepository,
  type DataRepositorySchemaItem, type InsertDataRepositorySchemaItem,
  type DataLake, type InsertDataLake,
  type DataLakeSyncSchedule, type InsertDataLakeSyncSchedule,
  type DataInsightQuery, type InsertDataInsightQuery,
  type InsightReportSchedule, type InsertInsightReportSchedule,
  type DataSemanticEntity, type InsertDataSemanticEntity,
  type DataSemanticLayer, type InsertDataSemanticLayer,
  type PricingConfig, type InsertPricingConfig,
  type CustomApp, type InsertCustomApp,
  integrationFolders, integrations, integrationLogs,
  type IntegrationFolder, type InsertIntegrationFolder,
  type Integration, type InsertIntegration,
  type IntegrationLog, type InsertIntegrationLog,
  type CommandCentreInstructions,
  type EmployeePayComponent, type InsertEmployeePayComponent,
  type PayTransaction, type InsertPayTransaction,
  type PayItem, type InsertPayItem,
  type User, type InsertUser,
  type Employee, type InsertEmployee,
  type LeaveRequest, type InsertLeaveRequest,
  type Attendance, type InsertAttendance,
  type JobPosting, type InsertJobPosting,
  type PayrollRecord, type InsertPayrollRecord,
  type Company, type InsertCompany,
  type Role, type InsertRole,
  type PlatformUser, type InsertPlatformUser,
  type UserRole, type InsertUserRole,
  type UserHashcode, type InsertUserHashcode,
  type Announcement, type InsertAnnouncement,
  type CountryPayrollConfig, type InsertCountryPayrollConfig,
  type InvoiceTemplate, type InsertInvoiceTemplate,
  type Invoice, type InsertInvoice,
  type PaymentMethod, type InsertPaymentMethod,
  type PlatformAlert, type InsertPlatformAlert,
  type HelpdeskTicket, type InsertHelpdeskTicket,
  type HelpdeskMessage, type InsertHelpdeskMessage,
  type EmailConfig, type InsertEmailConfig,
  type CustomPage, type InsertCustomPage, type CustomPageSectionData, type InsertCustomPageSectionData,
  type PageSection, type InsertPageSection,
  type AiAgentModule, type InsertAiAgentModule,
  type AiAgent, type InsertAiAgent,
  type AiOrchestratorWorkflow, type InsertAiOrchestratorWorkflow,
  type WorkflowSubscription, type InsertWorkflowSubscription,
  type PayrollConfigSubscription, type InsertPayrollConfigSubscription,
  type SelfHealingRun, type InsertSelfHealingRun,
  type SelfHealingIssue, type InsertSelfHealingIssue,
  type AiExecutionLog, type InsertAiExecutionLog,
  type OrchestratorRoleMapping, type InsertOrchestratorRoleMapping,
  type Notification, type InsertNotification,
  type AccountTransaction, type InsertAccountTransaction,
  type AutopayCard, type InsertAutopayCard,
  type AutopaySettings, type InsertAutopaySettings,
  type CreditNote, type InsertCreditNote,
  type CommandCentreAlert, type InsertCommandCentreAlert,
  type ResourceAccessMapping, type InsertResourceAccessMapping,
  type SalaryAdvance, type InsertSalaryAdvance,
  type PayrollAdjustment, type InsertPayrollAdjustment,
} from "@shared/schema";

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

import { seal, open, sealSecrets, openSecrets } from "./secret-box";
const openEmailConfig = <T extends { password: string }>(c: T): T => ({ ...c, password: (open(c.password) as string) ?? "" });
const openIntegration = <T extends { authConfig: any }>(i: T): T => ({ ...i, authConfig: openSecrets(i.authConfig) });

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  getCompanies(): Promise<Company[]>;
  getCompany(id: string): Promise<Company | undefined>;
  getCompanyByShortCode(shortCode: string): Promise<Company | undefined>;
  createCompany(company: InsertCompany): Promise<Company>;
  updateCompany(id: string, company: Partial<InsertCompany>): Promise<Company | undefined>;
  deleteCompany(id: string): Promise<void>;

  getRoles(companyId?: string | null): Promise<Role[]>;
  getRole(id: string): Promise<Role | undefined>;
  createRole(role: InsertRole): Promise<Role>;
  updateRole(id: string, role: Partial<InsertRole>): Promise<Role | undefined>;
  deleteRole(id: string): Promise<void>;

  getPlatformUsers(companyId?: string | null): Promise<PlatformUser[]>;
  getPlatformUser(id: string): Promise<PlatformUser | undefined>;
  getPlatformUserByEmail(email: string): Promise<PlatformUser | undefined>;
  createPlatformUser(user: InsertPlatformUser): Promise<PlatformUser>;
  updatePlatformUser(id: string, user: Partial<InsertPlatformUser>): Promise<PlatformUser | undefined>;
  deletePlatformUser(id: string): Promise<void>;

  getUserRoles(userId: string): Promise<UserRole[]>;
  assignRole(userRole: InsertUserRole): Promise<UserRole>;
  removeRole(userId: string, roleId: string): Promise<void>;
  removeAllUserRoles(userId: string): Promise<void>;

  getUserHashcodes(userId: string): Promise<UserHashcode[]>;
  getHashcodeByPeriod(userId: string, payPeriod: string, year: number): Promise<UserHashcode | undefined>;
  createHashcode(hashcode: InsertUserHashcode): Promise<UserHashcode>;

  getEmployees(companyId?: string | null): Promise<Employee[]>;
  getEmployeesPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<Employee>>;
  getEmployee(id: string): Promise<Employee | undefined>;
  createEmployee(emp: InsertEmployee): Promise<Employee>;
  updateEmployee(id: string, emp: Partial<InsertEmployee>): Promise<Employee | undefined>;
  deleteEmployee(id: string): Promise<void>;
  getEmployeeCount(): Promise<number>;

  getLeaveRequests(companyId?: string | null): Promise<LeaveRequest[]>;
  getLeaveRequestsPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<LeaveRequest>>;
  getLeaveRequestsByEmployee(employeeId: string): Promise<LeaveRequest[]>;
  createLeaveRequest(req: InsertLeaveRequest): Promise<LeaveRequest>;
  updateLeaveRequestStatus(id: string, status: string): Promise<LeaveRequest | undefined>;

  getAttendanceRecords(companyId?: string | null): Promise<Attendance[]>;
  getAttendancePaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<Attendance>>;
  getAttendanceByEmployee(employeeId: string): Promise<Attendance[]>;
  createAttendance(att: InsertAttendance): Promise<Attendance>;
  updateAttendance(id: string, data: Partial<InsertAttendance>): Promise<Attendance | undefined>;

  getJobPostings(companyId?: string | null): Promise<JobPosting[]>;
  getJobPostingsPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<JobPosting>>;
  getJobPosting(id: string): Promise<JobPosting | undefined>;
  createJobPosting(job: InsertJobPosting): Promise<JobPosting>;
  updateJobPosting(id: string, job: Partial<InsertJobPosting>): Promise<JobPosting | undefined>;

  getPayrollRecords(companyId?: string | null): Promise<PayrollRecord[]>;
  getPayrollRecordsPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<PayrollRecord>>;
  getPayrollByEmployee(employeeId: string): Promise<PayrollRecord[]>;
  createPayrollRecord(rec: InsertPayrollRecord): Promise<PayrollRecord>;

  getAnnouncements(companyId?: string | null): Promise<Announcement[]>;
  getAnnouncement(id: string): Promise<Announcement | undefined>;
  createAnnouncement(ann: InsertAnnouncement): Promise<Announcement>;
  updateAnnouncement(id: string, ann: Partial<InsertAnnouncement>): Promise<Announcement | undefined>;
  publishAnnouncement(id: string): Promise<Announcement | undefined>;
  deleteAnnouncement(id: string): Promise<void>;

  getCountryPayrollConfigs(): Promise<CountryPayrollConfig[]>;
  getCountryPayrollConfig(id: string): Promise<CountryPayrollConfig | undefined>;
  createCountryPayrollConfig(config: InsertCountryPayrollConfig): Promise<CountryPayrollConfig>;
  updateCountryPayrollConfig(id: string, config: Partial<InsertCountryPayrollConfig>): Promise<CountryPayrollConfig | undefined>;
  deleteCountryPayrollConfig(id: string): Promise<void>;

  getInvoiceTemplates(companyId?: string | null): Promise<InvoiceTemplate[]>;
  getInvoiceTemplate(id: string): Promise<InvoiceTemplate | undefined>;
  createInvoiceTemplate(tmpl: InsertInvoiceTemplate): Promise<InvoiceTemplate>;
  updateInvoiceTemplate(id: string, tmpl: Partial<InsertInvoiceTemplate>): Promise<InvoiceTemplate | undefined>;
  deleteInvoiceTemplate(id: string): Promise<void>;

  getInvoices(companyId?: string | null): Promise<Invoice[]>;
  getInvoice(id: string): Promise<Invoice | undefined>;
  createInvoice(inv: InsertInvoice): Promise<Invoice>;
  updateInvoice(id: string, inv: Partial<InsertInvoice>): Promise<Invoice | undefined>;
  deleteInvoice(id: string): Promise<void>;

  getPaymentMethods(companyId?: string | null): Promise<PaymentMethod[]>;
  getPaymentMethod(id: string): Promise<PaymentMethod | undefined>;
  createPaymentMethod(pm: InsertPaymentMethod): Promise<PaymentMethod>;
  updatePaymentMethod(id: string, pm: Partial<InsertPaymentMethod>): Promise<PaymentMethod | undefined>;
  deletePaymentMethod(id: string): Promise<void>;

  getPlatformAlerts(): Promise<PlatformAlert[]>;
  createPlatformAlert(alert: InsertPlatformAlert): Promise<PlatformAlert>;
  resolveAlert(id: string): Promise<PlatformAlert | undefined>;

  getHelpdeskTickets(): Promise<HelpdeskTicket[]>;
  getHelpdeskTicketsPaginated(page: number, limit: number): Promise<PaginatedResult<HelpdeskTicket>>;
  getHelpdeskTicket(id: string): Promise<HelpdeskTicket | undefined>;
  createHelpdeskTicket(ticket: InsertHelpdeskTicket): Promise<HelpdeskTicket>;
  updateHelpdeskTicket(id: string, ticket: Partial<InsertHelpdeskTicket>): Promise<HelpdeskTicket | undefined>;
  updateTicketStatus(id: string, status: string): Promise<HelpdeskTicket | undefined>;
  deleteHelpdeskTicket(id: string): Promise<void>;
  getTicketMessages(ticketId: string): Promise<HelpdeskMessage[]>;
  createTicketMessage(msg: InsertHelpdeskMessage): Promise<HelpdeskMessage>;

  getEmailConfigs(companyId?: string | null): Promise<EmailConfig[]>;
  getEmailConfig(id: string): Promise<EmailConfig | undefined>;
  createEmailConfig(config: InsertEmailConfig): Promise<EmailConfig>;
  updateEmailConfig(id: string, config: Partial<InsertEmailConfig>): Promise<EmailConfig | undefined>;
  deleteEmailConfig(id: string): Promise<void>;

  getPageSections(companyId?: string | null): Promise<PageSection[]>;
  getPageSection(id: string): Promise<PageSection | undefined>;
  createPageSection(section: InsertPageSection): Promise<PageSection>;
  updatePageSection(id: string, section: Partial<InsertPageSection>): Promise<PageSection | undefined>;
  deletePageSection(id: string): Promise<void>;

  getCustomPages(companyId?: string | null): Promise<CustomPage[]>;
  getCustomPage(id: string): Promise<CustomPage | undefined>;
  getPublishedCustomPages(companyId?: string | null): Promise<CustomPage[]>;
  createCustomPage(page: InsertCustomPage): Promise<CustomPage>;
  updateCustomPage(id: string, page: Partial<InsertCustomPage>): Promise<CustomPage | undefined>;
  deleteCustomPage(id: string): Promise<void>;
  getPageSectionData(pageId: string, companyId?: string | null): Promise<CustomPageSectionData[]>;
  upsertPageSectionData(pageId: string, sectionId: string, companyId: string | null, data: any[]): Promise<CustomPageSectionData>;
  clearPageSectionData(pageId: string, sectionId: string): Promise<void>;

  getAiAgentModules(): Promise<AiAgentModule[]>;
  createAiAgentModule(mod: InsertAiAgentModule): Promise<AiAgentModule>;
  deleteAiAgentModule(id: string): Promise<void>;
  deleteAiAgentModulesByCategory(category: string): Promise<void>;

  getAiAgents(): Promise<AiAgent[]>;
  getAiAgentsByModule(module: string): Promise<AiAgent[]>;
  getAiAgent(id: string): Promise<AiAgent | undefined>;
  createAiAgent(agent: InsertAiAgent): Promise<AiAgent>;
  updateAiAgent(id: string, agent: Partial<InsertAiAgent>): Promise<AiAgent | undefined>;
  deleteAiAgent(id: string): Promise<void>;

  getAiWorkflows(companyId?: string | null): Promise<AiOrchestratorWorkflow[]>;
  getAiWorkflow(id: string): Promise<AiOrchestratorWorkflow | undefined>;
  createAiWorkflow(wf: InsertAiOrchestratorWorkflow): Promise<AiOrchestratorWorkflow>;
  updateAiWorkflow(id: string, wf: Partial<InsertAiOrchestratorWorkflow>): Promise<AiOrchestratorWorkflow | undefined>;
  deleteAiWorkflow(id: string): Promise<void>;

  getAiExecutionLogs(companyId?: string | null): Promise<AiExecutionLog[]>;
  getAiExecutionLogsPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<AiExecutionLog>>;
  getAiExecutionLog(id: string): Promise<AiExecutionLog | undefined>;
  getChildExecutionLogs(parentLogId: string): Promise<AiExecutionLog[]>;
  createAiExecutionLog(log: InsertAiExecutionLog): Promise<AiExecutionLog>;
  updateAiExecutionLog(id: string, data: Partial<AiExecutionLog>): Promise<AiExecutionLog | undefined>;

  getPublishedWorkflows(): Promise<AiOrchestratorWorkflow[]>;
  getWorkflowSubscriptions(workflowId: string): Promise<WorkflowSubscription[]>;
  getWorkflowSubscriptionsByCompany(companyId: string): Promise<WorkflowSubscription[]>;
  createWorkflowSubscription(sub: InsertWorkflowSubscription): Promise<WorkflowSubscription>;
  deleteWorkflowSubscription(workflowId: string, companyId: string): Promise<void>;

  getPublishedPayrollConfigs(): Promise<CountryPayrollConfig[]>;

  // Self-healing
  getSelfHealingRuns(): Promise<SelfHealingRun[]>;
  getSelfHealingRunsPaginated(page: number, limit: number): Promise<PaginatedResult<SelfHealingRun>>;
  getSelfHealingRun(id: string): Promise<SelfHealingRun | undefined>;
  createSelfHealingRun(run: InsertSelfHealingRun): Promise<SelfHealingRun>;
  updateSelfHealingRun(id: string, data: Partial<SelfHealingRun>): Promise<SelfHealingRun | undefined>;
  getSelfHealingIssues(runId?: string | null): Promise<SelfHealingIssue[]>;
  getSelfHealingIssuesPaginated(runId: string | null, page: number, limit: number): Promise<PaginatedResult<SelfHealingIssue>>;
  getSelfHealingIssue(id: string): Promise<SelfHealingIssue | undefined>;
  createSelfHealingIssue(issue: InsertSelfHealingIssue): Promise<SelfHealingIssue>;
  updateSelfHealingIssue(id: string, data: Partial<SelfHealingIssue>): Promise<SelfHealingIssue | undefined>;
  deleteSelfHealingIssue(id: string): Promise<void>;
  getPayrollConfigSubscriptions(configId: string): Promise<PayrollConfigSubscription[]>;
  getPayrollConfigSubscriptionsByCompany(companyId: string): Promise<PayrollConfigSubscription[]>;
  createPayrollConfigSubscription(sub: InsertPayrollConfigSubscription): Promise<PayrollConfigSubscription>;
  deletePayrollConfigSubscription(configId: string, companyId: string): Promise<void>;

  getSubCompanies(parentCompanyId: string): Promise<Company[]>;

  getOrchestratorRoleMappings(companyId: string): Promise<OrchestratorRoleMapping[]>;
  getOrchestratorRoleMappingsByWorkflow(workflowId: string, companyId: string): Promise<OrchestratorRoleMapping[]>;
  createOrchestratorRoleMapping(mapping: InsertOrchestratorRoleMapping): Promise<OrchestratorRoleMapping>;
  deleteOrchestratorRoleMapping(id: string): Promise<void>;

  getResourceAccessMappings(companyId: string): Promise<ResourceAccessMapping[]>;
  getResourceAccessMappingsByType(companyId: string, resourceType: string): Promise<ResourceAccessMapping[]>;
  createResourceAccessMapping(mapping: InsertResourceAccessMapping): Promise<ResourceAccessMapping>;
  deleteResourceAccessMapping(id: string): Promise<void>;
  deleteResourceAccessMappingScoped(id: string, companyId: string): Promise<void>;
  deleteResourceAccessMappingsByResource(companyId: string, resourceType: string, resourceId: string): Promise<void>;

  getNotifications(companyId?: string): Promise<Notification[]>;
  getNotificationsPaginated(companyId: string | undefined, page: number, limit: number): Promise<PaginatedResult<Notification>>;
  createNotification(notification: InsertNotification): Promise<Notification>;
  markNotificationRead(id: string): Promise<void>;
  deleteNotification(id: string): Promise<void>;

  getAccountTransactions(companyId: string): Promise<AccountTransaction[]>;
  getAccountTransactionsPaginated(companyId: string, page: number, limit: number): Promise<PaginatedResult<AccountTransaction>>;
  createAccountTransaction(tx: InsertAccountTransaction): Promise<AccountTransaction>;

  getAutopayCards(companyId: string): Promise<AutopayCard[]>;
  getAutopayCard(id: string): Promise<AutopayCard | undefined>;
  createAutopayCard(card: InsertAutopayCard): Promise<AutopayCard>;
  updateAutopayCard(id: string, card: Partial<InsertAutopayCard>): Promise<AutopayCard | undefined>;
  deleteAutopayCard(id: string): Promise<void>;
  getAutopaySettings(companyId: string): Promise<AutopaySettings | undefined>;
  upsertAutopaySettings(settings: InsertAutopaySettings): Promise<AutopaySettings>;
  getCreditNotes(companyId: string): Promise<CreditNote[]>;
  getCreditNote(id: string): Promise<CreditNote | undefined>;
  createCreditNote(note: InsertCreditNote): Promise<CreditNote>;
  updateCreditNote(id: string, data: Partial<InsertCreditNote>): Promise<CreditNote | undefined>;
  getCommandCentreAlerts(companyId: string): Promise<CommandCentreAlert[]>;
  getCommandCentreAlert(id: string): Promise<CommandCentreAlert | undefined>;
  createCommandCentreAlert(alert: InsertCommandCentreAlert): Promise<CommandCentreAlert>;
  updateCommandCentreAlert(id: string, data: Partial<InsertCommandCentreAlert>): Promise<CommandCentreAlert | undefined>;

  getSalaryAdvances(companyId?: string | null): Promise<SalaryAdvance[]>;
  getSalaryAdvancesByEmployee(employeeId: string): Promise<SalaryAdvance[]>;
  createSalaryAdvance(advance: InsertSalaryAdvance): Promise<SalaryAdvance>;

  getPayrollAdjustments(companyId?: string | null): Promise<PayrollAdjustment[]>;
  getPayrollAdjustmentsByEmployee(employeeId: string): Promise<PayrollAdjustment[]>;
  createPayrollAdjustment(adj: InsertPayrollAdjustment): Promise<PayrollAdjustment>;

  getCommandCentreInstructions(companyId: string): Promise<CommandCentreInstructions | undefined>;
  upsertCommandCentreInstructions(companyId: string, instructions: string, updatedBy?: string): Promise<CommandCentreInstructions>;

  // Employee Pay Components
  getEmployeePayComponents(employeeId: string, companyId?: string): Promise<EmployeePayComponent[]>;
  getEmployeePayComponentsByCompany(companyId: string): Promise<EmployeePayComponent[]>;
  upsertEmployeePayComponents(components: InsertEmployeePayComponent[]): Promise<EmployeePayComponent[]>;
  deactivateEmployeePayComponents(employeeId: string, companyId: string): Promise<void>;

  // Pay Transactions
  getPayTransactions(companyId: string, payMonth?: string, payYear?: number): Promise<PayTransaction[]>;
  getPayTransactionByEmployee(employeeId: string, payMonth: string, payYear: number): Promise<PayTransaction | undefined>;
  createPayTransaction(tx: InsertPayTransaction): Promise<PayTransaction>;
  updatePayTransactionStatus(id: string, status: string, processedBy?: string): Promise<PayTransaction>;

  // Pay Items
  getPayItemsByTransaction(payTransactionId: string): Promise<PayItem[]>;
  getPayItemsByEmployee(employeeId: string, companyId: string, payMonth?: string, payYear?: number): Promise<PayItem[]>;
  upsertPayItems(items: InsertPayItem[]): Promise<PayItem[]>;

  // Pricing Config
  getPricingConfig(): Promise<PricingConfig | undefined>;
  upsertPricingConfig(data: InsertPricingConfig): Promise<PricingConfig>;

  // Integration Folders
  getFolders(companyId?: string | null): Promise<IntegrationFolder[]>;
  createFolder(data: InsertIntegrationFolder): Promise<IntegrationFolder>;
  updateFolder(id: string, data: Partial<InsertIntegrationFolder>): Promise<IntegrationFolder | undefined>;
  deleteFolder(id: string): Promise<void>;

  // Integrations
  getIntegrations(companyId?: string | null): Promise<Integration[]>;
  getIntegration(id: string): Promise<Integration | undefined>;
  createIntegration(integration: InsertIntegration): Promise<Integration>;
  updateIntegration(id: string, data: Partial<InsertIntegration>): Promise<Integration | undefined>;
  deleteIntegration(id: string): Promise<void>;

  // Integration Logs
  getIntegrationLogs(integrationId?: string, companyId?: string | null): Promise<IntegrationLog[]>;
  createIntegrationLog(log: InsertIntegrationLog): Promise<IntegrationLog>;

  getCustomApps(companyId?: string | null): Promise<CustomApp[]>;
  getCustomApp(id: string): Promise<CustomApp | undefined>;
  createCustomApp(app: InsertCustomApp): Promise<CustomApp>;
  updateCustomApp(id: string, data: Partial<InsertCustomApp>): Promise<CustomApp | undefined>;
  deleteCustomApp(id: string): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async createUser(user: InsertUser): Promise<User> {
    const [created] = await db.insert(users).values(user).returning();
    return created;
  }

  async getCompanies(): Promise<Company[]> {
    return db.select().from(companies);
  }

  async getCompany(id: string): Promise<Company | undefined> {
    const [c] = await db.select().from(companies).where(eq(companies.id, id));
    return c;
  }

  async getCompanyByShortCode(shortCode: string): Promise<Company | undefined> {
    const [c] = await db.select().from(companies).where(eq(companies.shortCode, shortCode));
    return c;
  }

  async createCompany(company: InsertCompany): Promise<Company> {
    const [created] = await db.insert(companies).values(company).returning();
    return created;
  }

  async updateCompany(id: string, company: Partial<InsertCompany>): Promise<Company | undefined> {
    const [updated] = await db.update(companies).set(company).where(eq(companies.id, id)).returning();
    return updated;
  }

  async deleteCompany(id: string): Promise<void> {
    await db.delete(companies).where(eq(companies.id, id));
  }

  async getRoles(companyId?: string | null): Promise<Role[]> {
    if (companyId) return db.select().from(roles).where(eq(roles.companyId, companyId));
    return db.select().from(roles);
  }

  async getRole(id: string): Promise<Role | undefined> {
    const [r] = await db.select().from(roles).where(eq(roles.id, id));
    return r;
  }

  async createRole(role: InsertRole): Promise<Role> {
    const [created] = await db.insert(roles).values(role).returning();
    return created;
  }

  async updateRole(id: string, role: Partial<InsertRole>): Promise<Role | undefined> {
    const [updated] = await db.update(roles).set(role).where(eq(roles.id, id)).returning();
    return updated;
  }

  async deleteRole(id: string): Promise<void> {
    await db.delete(roles).where(eq(roles.id, id));
  }

  async getPlatformUsers(companyId?: string | null): Promise<PlatformUser[]> {
    if (companyId) return db.select().from(platformUsers).where(eq(platformUsers.companyId, companyId));
    return db.select().from(platformUsers);
  }

  async getPlatformUser(id: string): Promise<PlatformUser | undefined> {
    const [u] = await db.select().from(platformUsers).where(eq(platformUsers.id, id));
    return u;
  }

  async getPlatformUserByEmail(email: string): Promise<PlatformUser | undefined> {
    const [u] = await db.select().from(platformUsers).where(eq(platformUsers.emailId, email));
    return u;
  }

  async createPlatformUser(user: InsertPlatformUser): Promise<PlatformUser> {
    const [created] = await db.insert(platformUsers).values(user).returning();
    return created;
  }

  async updatePlatformUser(id: string, user: Partial<InsertPlatformUser>): Promise<PlatformUser | undefined> {
    const [updated] = await db.update(platformUsers).set(user).where(eq(platformUsers.id, id)).returning();
    return updated;
  }

  async deletePlatformUser(id: string): Promise<void> {
    await db.delete(platformUsers).where(eq(platformUsers.id, id));
  }

  async getUserRoles(userId: string): Promise<UserRole[]> {
    return db.select().from(userRoles).where(eq(userRoles.userId, userId));
  }

  async assignRole(userRole: InsertUserRole): Promise<UserRole> {
    const [created] = await db.insert(userRoles).values(userRole).returning();
    return created;
  }

  async removeRole(userId: string, roleId: string): Promise<void> {
    await db.delete(userRoles).where(and(eq(userRoles.userId, userId), eq(userRoles.roleId, roleId)));
  }

  async removeAllUserRoles(userId: string): Promise<void> {
    await db.delete(userRoles).where(eq(userRoles.userId, userId));
  }

  async getUserHashcodes(userId: string): Promise<UserHashcode[]> {
    return db.select().from(userHashcodes).where(eq(userHashcodes.userId, userId));
  }

  async getHashcodeByPeriod(userId: string, payPeriod: string, year: number): Promise<UserHashcode | undefined> {
    const [h] = await db.select().from(userHashcodes)
      .where(and(eq(userHashcodes.userId, userId), eq(userHashcodes.payPeriod, payPeriod), eq(userHashcodes.year, year)));
    return h;
  }

  async createHashcode(hashcode: InsertUserHashcode): Promise<UserHashcode> {
    const [created] = await db.insert(userHashcodes).values(hashcode).returning();
    return created;
  }

  async getEmployees(companyId?: string | null): Promise<Employee[]> {
    if (companyId) return db.select().from(employees).where(eq(employees.companyId, companyId));
    return db.select().from(employees);
  }

  async getEmployeesPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<Employee>> {
    const cond = companyId ? eq(employees.companyId, companyId) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(employees).where(cond);
    const data = await db.select().from(employees).where(cond).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async getEmployee(id: string): Promise<Employee | undefined> {
    const [emp] = await db.select().from(employees).where(eq(employees.id, id));
    return emp;
  }

  async createEmployee(emp: InsertEmployee): Promise<Employee> {
    const [created] = await db.insert(employees).values(emp).returning();
    return created;
  }

  async updateEmployee(id: string, emp: Partial<InsertEmployee>): Promise<Employee | undefined> {
    const [updated] = await db.update(employees).set(emp).where(eq(employees.id, id)).returning();
    return updated;
  }

  async deleteEmployee(id: string): Promise<void> {
    await db.delete(employees).where(eq(employees.id, id));
  }

  async getEmployeeCount(): Promise<number> {
    const result = await db.select().from(employees);
    return result.length;
  }

  async getLeaveRequests(companyId?: string | null): Promise<LeaveRequest[]> {
    if (companyId) return db.select().from(leaveRequests).where(eq(leaveRequests.companyId, companyId));
    return db.select().from(leaveRequests);
  }

  async getLeaveRequestsPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<LeaveRequest>> {
    const cond = companyId ? eq(leaveRequests.companyId, companyId) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(leaveRequests).where(cond);
    const data = await db.select().from(leaveRequests).where(cond).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async getLeaveRequestsByEmployee(employeeId: string): Promise<LeaveRequest[]> {
    return db.select().from(leaveRequests).where(eq(leaveRequests.employeeId, employeeId));
  }

  async createLeaveRequest(req: InsertLeaveRequest): Promise<LeaveRequest> {
    const [created] = await db.insert(leaveRequests).values(req).returning();
    return created;
  }

  async updateLeaveRequestStatus(id: string, status: string): Promise<LeaveRequest | undefined> {
    const [updated] = await db.update(leaveRequests).set({ status }).where(eq(leaveRequests.id, id)).returning();
    return updated;
  }

  async getAttendanceRecords(companyId?: string | null): Promise<Attendance[]> {
    if (companyId) return db.select().from(attendance).where(eq(attendance.companyId, companyId));
    return db.select().from(attendance);
  }

  async getAttendancePaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<Attendance>> {
    const cond = companyId ? eq(attendance.companyId, companyId) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(attendance).where(cond);
    const data = await db.select().from(attendance).where(cond).orderBy(desc(attendance.date)).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async getAttendanceByEmployee(employeeId: string): Promise<Attendance[]> {
    return db.select().from(attendance).where(eq(attendance.employeeId, employeeId));
  }

  async createAttendance(att: InsertAttendance): Promise<Attendance> {
    const [created] = await db.insert(attendance).values(att).returning();
    return created;
  }

  async updateAttendance(id: string, data: Partial<InsertAttendance>): Promise<Attendance | undefined> {
    const [updated] = await db.update(attendance).set(data).where(eq(attendance.id, id)).returning();
    return updated;
  }

  async getJobPostings(companyId?: string | null): Promise<JobPosting[]> {
    if (companyId) return db.select().from(jobPostings).where(eq(jobPostings.companyId, companyId));
    return db.select().from(jobPostings);
  }

  async getJobPostingsPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<JobPosting>> {
    const cond = companyId ? eq(jobPostings.companyId, companyId) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(jobPostings).where(cond);
    const data = await db.select().from(jobPostings).where(cond).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async getJobPosting(id: string): Promise<JobPosting | undefined> {
    const [job] = await db.select().from(jobPostings).where(eq(jobPostings.id, id));
    return job;
  }

  async createJobPosting(job: InsertJobPosting): Promise<JobPosting> {
    const [created] = await db.insert(jobPostings).values(job).returning();
    return created;
  }

  async updateJobPosting(id: string, job: Partial<InsertJobPosting>): Promise<JobPosting | undefined> {
    const [updated] = await db.update(jobPostings).set(job).where(eq(jobPostings.id, id)).returning();
    return updated;
  }

  async getPayrollRecords(companyId?: string | null): Promise<PayrollRecord[]> {
    if (companyId) return db.select().from(payrollRecords).where(eq(payrollRecords.companyId, companyId));
    return db.select().from(payrollRecords);
  }

  async getPayrollRecordsPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<PayrollRecord>> {
    const cond = companyId ? eq(payrollRecords.companyId, companyId) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(payrollRecords).where(cond);
    const data = await db.select().from(payrollRecords).where(cond).orderBy(desc(payrollRecords.createdAt)).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async getPayrollByEmployee(employeeId: string): Promise<PayrollRecord[]> {
    return db.select().from(payrollRecords).where(eq(payrollRecords.employeeId, employeeId));
  }

  async createPayrollRecord(rec: InsertPayrollRecord): Promise<PayrollRecord> {
    const [created] = await db.insert(payrollRecords).values(rec).returning();
    return created;
  }

  async getAnnouncements(companyId?: string | null): Promise<Announcement[]> {
    if (companyId) return db.select().from(announcements).where(eq(announcements.companyId, companyId)).orderBy(desc(announcements.createdAt));
    return db.select().from(announcements).orderBy(desc(announcements.createdAt));
  }

  async getAnnouncement(id: string): Promise<Announcement | undefined> {
    const [a] = await db.select().from(announcements).where(eq(announcements.id, id));
    return a;
  }

  async createAnnouncement(ann: InsertAnnouncement): Promise<Announcement> {
    const [created] = await db.insert(announcements).values(ann).returning();
    return created;
  }

  async updateAnnouncement(id: string, ann: Partial<InsertAnnouncement>): Promise<Announcement | undefined> {
    const [updated] = await db.update(announcements).set(ann).where(eq(announcements.id, id)).returning();
    return updated;
  }

  async publishAnnouncement(id: string): Promise<Announcement | undefined> {
    const [updated] = await db.update(announcements)
      .set({ status: "published", publishedAt: new Date() })
      .where(eq(announcements.id, id)).returning();
    return updated;
  }

  async deleteAnnouncement(id: string): Promise<void> {
    await db.delete(announcements).where(eq(announcements.id, id));
  }

  async getCountryPayrollConfigs(): Promise<CountryPayrollConfig[]> {
    return db.select().from(countryPayrollConfigs);
  }

  async getCountryPayrollConfig(id: string): Promise<CountryPayrollConfig | undefined> {
    const [c] = await db.select().from(countryPayrollConfigs).where(eq(countryPayrollConfigs.id, id));
    return c;
  }

  async createCountryPayrollConfig(config: InsertCountryPayrollConfig): Promise<CountryPayrollConfig> {
    const [created] = await db.insert(countryPayrollConfigs).values(config).returning();
    return created;
  }

  async updateCountryPayrollConfig(id: string, config: Partial<InsertCountryPayrollConfig>): Promise<CountryPayrollConfig | undefined> {
    const [updated] = await db.update(countryPayrollConfigs).set(config).where(eq(countryPayrollConfigs.id, id)).returning();
    return updated;
  }

  async deleteCountryPayrollConfig(id: string): Promise<void> {
    await db.delete(countryPayrollConfigs).where(eq(countryPayrollConfigs.id, id));
  }

  async getInvoiceTemplates(companyId?: string | null): Promise<InvoiceTemplate[]> {
    if (companyId) return db.select().from(invoiceTemplates).where(eq(invoiceTemplates.companyId, companyId));
    return db.select().from(invoiceTemplates);
  }

  async getInvoiceTemplate(id: string): Promise<InvoiceTemplate | undefined> {
    const [t] = await db.select().from(invoiceTemplates).where(eq(invoiceTemplates.id, id));
    return t;
  }

  async createInvoiceTemplate(tmpl: InsertInvoiceTemplate): Promise<InvoiceTemplate> {
    const [created] = await db.insert(invoiceTemplates).values(tmpl).returning();
    return created;
  }

  async updateInvoiceTemplate(id: string, tmpl: Partial<InsertInvoiceTemplate>): Promise<InvoiceTemplate | undefined> {
    const [updated] = await db.update(invoiceTemplates).set(tmpl).where(eq(invoiceTemplates.id, id)).returning();
    return updated;
  }

  async deleteInvoiceTemplate(id: string): Promise<void> {
    await db.delete(invoiceTemplates).where(eq(invoiceTemplates.id, id));
  }

  async getInvoices(companyId?: string | null): Promise<Invoice[]> {
    if (companyId) return db.select().from(invoices).where(eq(invoices.companyId, companyId)).orderBy(desc(invoices.createdAt));
    return db.select().from(invoices).orderBy(desc(invoices.createdAt));
  }

  async getInvoice(id: string): Promise<Invoice | undefined> {
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, id));
    return inv;
  }

  async createInvoice(inv: InsertInvoice): Promise<Invoice> {
    const [created] = await db.insert(invoices).values(inv).returning();
    return created;
  }

  async updateInvoice(id: string, inv: Partial<InsertInvoice>): Promise<Invoice | undefined> {
    const [updated] = await db.update(invoices).set(inv).where(eq(invoices.id, id)).returning();
    return updated;
  }

  async deleteInvoice(id: string): Promise<void> {
    await db.delete(invoices).where(eq(invoices.id, id));
  }

  async getPaymentMethods(companyId?: string | null): Promise<PaymentMethod[]> {
    if (companyId) return db.select().from(paymentMethods).where(eq(paymentMethods.companyId, companyId));
    return db.select().from(paymentMethods);
  }

  async getPaymentMethod(id: string): Promise<PaymentMethod | undefined> {
    const [pm] = await db.select().from(paymentMethods).where(eq(paymentMethods.id, id));
    return pm;
  }

  async createPaymentMethod(pm: InsertPaymentMethod): Promise<PaymentMethod> {
    const [created] = await db.insert(paymentMethods).values(pm).returning();
    return created;
  }

  async updatePaymentMethod(id: string, pm: Partial<InsertPaymentMethod>): Promise<PaymentMethod | undefined> {
    const [updated] = await db.update(paymentMethods).set(pm).where(eq(paymentMethods.id, id)).returning();
    return updated;
  }

  async deletePaymentMethod(id: string): Promise<void> {
    await db.delete(paymentMethods).where(eq(paymentMethods.id, id));
  }

  async getPlatformAlerts(): Promise<PlatformAlert[]> {
    return db.select().from(platformAlerts).orderBy(desc(platformAlerts.createdAt));
  }

  async createPlatformAlert(alert: InsertPlatformAlert): Promise<PlatformAlert> {
    const [created] = await db.insert(platformAlerts).values(alert).returning();
    return created;
  }

  async resolveAlert(id: string): Promise<PlatformAlert | undefined> {
    const [updated] = await db.update(platformAlerts)
      .set({ isResolved: true, resolvedAt: new Date() })
      .where(eq(platformAlerts.id, id)).returning();
    return updated;
  }

  async getHelpdeskTickets(): Promise<HelpdeskTicket[]> {
    return db.select().from(helpdeskTickets).orderBy(desc(helpdeskTickets.createdAt));
  }

  async getHelpdeskTicketsPaginated(page: number, limit: number): Promise<PaginatedResult<HelpdeskTicket>> {
    const [{ total }] = await db.select({ total: count() }).from(helpdeskTickets);
    const data = await db.select().from(helpdeskTickets).orderBy(desc(helpdeskTickets.createdAt)).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async getHelpdeskTicket(id: string): Promise<HelpdeskTicket | undefined> {
    const [t] = await db.select().from(helpdeskTickets).where(eq(helpdeskTickets.id, id));
    return t;
  }

  async createHelpdeskTicket(ticket: InsertHelpdeskTicket): Promise<HelpdeskTicket> {
    const [created] = await db.insert(helpdeskTickets).values(ticket).returning();
    return created;
  }

  async updateHelpdeskTicket(id: string, ticket: Partial<InsertHelpdeskTicket>): Promise<HelpdeskTicket | undefined> {
    const [updated] = await db.update(helpdeskTickets).set({ ...ticket, updatedAt: new Date() }).where(eq(helpdeskTickets.id, id)).returning();
    return updated;
  }

  async updateTicketStatus(id: string, status: string): Promise<HelpdeskTicket | undefined> {
    const now = new Date();
    const extra: Record<string, any> = { status, updatedAt: now };
    if (status === "resolved") extra.resolvedAt = now;
    if (status === "closed") extra.closedAt = now;
    const [updated] = await db.update(helpdeskTickets).set(extra).where(eq(helpdeskTickets.id, id)).returning();
    return updated;
  }

  async deleteHelpdeskTicket(id: string): Promise<void> {
    await db.delete(helpdeskMessages).where(eq(helpdeskMessages.ticketId, id));
    await db.delete(helpdeskTickets).where(eq(helpdeskTickets.id, id));
  }

  async getTicketMessages(ticketId: string): Promise<HelpdeskMessage[]> {
    return db.select().from(helpdeskMessages).where(eq(helpdeskMessages.ticketId, ticketId)).orderBy(helpdeskMessages.createdAt);
  }

  async createTicketMessage(msg: InsertHelpdeskMessage): Promise<HelpdeskMessage> {
    const [created] = await db.insert(helpdeskMessages).values(msg).returning();
    return created;
  }

  // Email account passwords are stored encrypted (server/secret-box.ts) and returned decrypted.
  async getEmailConfigs(companyId?: string | null): Promise<EmailConfig[]> {
    const rows = companyId
      ? await db.select().from(emailConfigs).where(eq(emailConfigs.companyId, companyId)).orderBy(desc(emailConfigs.createdAt))
      : await db.select().from(emailConfigs).orderBy(desc(emailConfigs.createdAt));
    return rows.map(openEmailConfig);
  }

  async getEmailConfig(id: string): Promise<EmailConfig | undefined> {
    const [config] = await db.select().from(emailConfigs).where(eq(emailConfigs.id, id));
    return config ? openEmailConfig(config) : config;
  }

  async createEmailConfig(config: InsertEmailConfig): Promise<EmailConfig> {
    // Only one default per company (or among the platform's own accounts).
    if (config.isDefault) await db.update(emailConfigs).set({ isDefault: false }).where(config.companyId ? eq(emailConfigs.companyId, config.companyId) : isNull(emailConfigs.companyId));
    const [created] = await db.insert(emailConfigs).values({ ...config, password: seal(config.password) as string }).returning();
    return openEmailConfig(created);
  }

  async updateEmailConfig(id: string, config: Partial<InsertEmailConfig>): Promise<EmailConfig | undefined> {
    if (config.isDefault) {
      const [current] = await db.select().from(emailConfigs).where(eq(emailConfigs.id, id));
      if (current) await db.update(emailConfigs).set({ isDefault: false }).where(current.companyId ? eq(emailConfigs.companyId, current.companyId) : isNull(emailConfigs.companyId));
    }
    const data = { ...config, ...(config.password !== undefined ? { password: seal(config.password) as string } : {}) };
    const [updated] = await db.update(emailConfigs).set({ ...data, updatedAt: new Date() }).where(eq(emailConfigs.id, id)).returning();
    return updated ? openEmailConfig(updated) : updated;
  }

  async deleteEmailConfig(id: string): Promise<void> {
    await db.delete(emailConfigs).where(eq(emailConfigs.id, id));
  }

  async getPageSections(companyId?: string | null): Promise<PageSection[]> {
    if (companyId) return db.select().from(pageSections).where(eq(pageSections.companyId, companyId)).orderBy(pageSections.sortOrder, pageSections.name);
    return db.select().from(pageSections).orderBy(pageSections.sortOrder, pageSections.name);
  }

  async getPageSection(id: string): Promise<PageSection | undefined> {
    const [section] = await db.select().from(pageSections).where(eq(pageSections.id, id));
    return section;
  }

  async createPageSection(section: InsertPageSection): Promise<PageSection> {
    const [created] = await db.insert(pageSections).values(section).returning();
    return created;
  }

  async updatePageSection(id: string, section: Partial<InsertPageSection>): Promise<PageSection | undefined> {
    const [updated] = await db.update(pageSections).set({ ...section, updatedAt: new Date() }).where(eq(pageSections.id, id)).returning();
    return updated;
  }

  async deletePageSection(id: string): Promise<void> {
    await db.delete(pageSections).where(eq(pageSections.id, id));
  }

  async getCustomPages(companyId?: string | null): Promise<CustomPage[]> {
    if (companyId) return db.select().from(customPages).where(eq(customPages.companyId, companyId)).orderBy(customPages.menuSection, customPages.name);
    return db.select().from(customPages).orderBy(customPages.menuSection, customPages.name);
  }

  async getCustomPage(id: string): Promise<CustomPage | undefined> {
    const [page] = await db.select().from(customPages).where(eq(customPages.id, id));
    return page;
  }

  async getPublishedCustomPages(companyId?: string | null): Promise<CustomPage[]> {
    if (companyId) {
      return db.select().from(customPages).where(
        and(eq(customPages.publishStatus, "published"), eq(customPages.companyId, companyId))
      ).orderBy(customPages.menuSection, customPages.name);
    }
    return db.select().from(customPages).where(eq(customPages.publishStatus, "published")).orderBy(customPages.menuSection, customPages.name);
  }

  async createCustomPage(page: InsertCustomPage): Promise<CustomPage> {
    const [created] = await db.insert(customPages).values(page).returning();
    return created;
  }

  async updateCustomPage(id: string, page: Partial<InsertCustomPage>): Promise<CustomPage | undefined> {
    const [updated] = await db.update(customPages).set({ ...page, updatedAt: new Date() }).where(eq(customPages.id, id)).returning();
    return updated;
  }

  async deleteCustomPage(id: string): Promise<void> {
    await db.delete(customPages).where(eq(customPages.id, id));
  }

  async getPageSectionData(pageId: string, companyId?: string | null): Promise<CustomPageSectionData[]> {
    if (companyId) {
      // Return rows scoped to this company OR global rows (company_id IS NULL)
      return db.select().from(customPageSectionData).where(
        and(
          eq(customPageSectionData.pageId, pageId),
          or(eq(customPageSectionData.companyId, companyId), isNull(customPageSectionData.companyId))
        )
      );
    }
    return db.select().from(customPageSectionData).where(eq(customPageSectionData.pageId, pageId));
  }

  async upsertPageSectionData(pageId: string, sectionId: string, companyId: string | null, data: any[]): Promise<CustomPageSectionData> {
    const existing = await db.select().from(customPageSectionData)
      .where(and(eq(customPageSectionData.pageId, pageId), eq(customPageSectionData.sectionId, sectionId)));
    if (existing.length > 0) {
      const [updated] = await db.update(customPageSectionData)
        .set({ data, updatedAt: new Date() })
        .where(and(eq(customPageSectionData.pageId, pageId), eq(customPageSectionData.sectionId, sectionId)))
        .returning();
      return updated;
    }
    const [created] = await db.insert(customPageSectionData).values({ pageId, sectionId, companyId, data }).returning();
    return created;
  }

  async clearPageSectionData(pageId: string, sectionId: string): Promise<void> {
    await db.delete(customPageSectionData)
      .where(and(eq(customPageSectionData.pageId, pageId), eq(customPageSectionData.sectionId, sectionId)));
  }

  async getAiAgentModules(): Promise<AiAgentModule[]> {
    return db.select().from(aiAgentModules).orderBy(aiAgentModules.category, aiAgentModules.sortOrder, aiAgentModules.name);
  }

  async createAiAgentModule(mod: InsertAiAgentModule): Promise<AiAgentModule> {
    const [created] = await db.insert(aiAgentModules).values(mod).returning();
    return created;
  }

  async deleteAiAgentModule(id: string): Promise<void> {
    await db.delete(aiAgentModules).where(eq(aiAgentModules.id, id));
  }

  async deleteAiAgentModulesByCategory(category: string): Promise<void> {
    await db.delete(aiAgentModules).where(eq(aiAgentModules.category, category));
  }

  async getAiAgents(): Promise<AiAgent[]> {
    return db.select().from(aiAgents).orderBy(aiAgents.module, aiAgents.name);
  }

  async getAiAgentsByModule(module: string): Promise<AiAgent[]> {
    return db.select().from(aiAgents).where(eq(aiAgents.module, module)).orderBy(aiAgents.name);
  }

  async getAiAgent(id: string): Promise<AiAgent | undefined> {
    const [agent] = await db.select().from(aiAgents).where(eq(aiAgents.id, id));
    if (agent) return agent;
    const [byName] = await db.select().from(aiAgents).where(eq(aiAgents.name, id));
    return byName;
  }

  async createAiAgent(agent: InsertAiAgent): Promise<AiAgent> {
    const [created] = await db.insert(aiAgents).values(agent).returning();
    return created;
  }

  async updateAiAgent(id: string, agent: Partial<InsertAiAgent>): Promise<AiAgent | undefined> {
    const [updated] = await db.update(aiAgents).set({ ...agent, updatedAt: new Date() }).where(eq(aiAgents.id, id)).returning();
    return updated;
  }

  async deleteAiAgent(id: string): Promise<void> {
    await db.delete(aiAgents).where(eq(aiAgents.id, id));
  }

  async getAiWorkflows(companyId?: string | null): Promise<AiOrchestratorWorkflow[]> {
    if (companyId) return db.select().from(aiOrchestratorWorkflows).where(eq(aiOrchestratorWorkflows.companyId, companyId)).orderBy(desc(aiOrchestratorWorkflows.createdAt));
    return db.select().from(aiOrchestratorWorkflows).orderBy(desc(aiOrchestratorWorkflows.createdAt));
  }

  async getAiWorkflow(id: string): Promise<AiOrchestratorWorkflow | undefined> {
    const [wf] = await db.select().from(aiOrchestratorWorkflows).where(eq(aiOrchestratorWorkflows.id, id));
    return wf;
  }

  async createAiWorkflow(wf: InsertAiOrchestratorWorkflow): Promise<AiOrchestratorWorkflow> {
    const [created] = await db.insert(aiOrchestratorWorkflows).values(wf).returning();
    return created;
  }

  async updateAiWorkflow(id: string, wf: Partial<InsertAiOrchestratorWorkflow>): Promise<AiOrchestratorWorkflow | undefined> {
    const [updated] = await db.update(aiOrchestratorWorkflows).set({ ...wf, updatedAt: new Date() }).where(eq(aiOrchestratorWorkflows.id, id)).returning();
    return updated;
  }

  async deleteAiWorkflow(id: string): Promise<void> {
    await db.delete(aiOrchestratorWorkflows).where(eq(aiOrchestratorWorkflows.id, id));
  }

  async getAiExecutionLogs(companyId?: string | null): Promise<AiExecutionLog[]> {
    if (companyId) return db.select().from(aiExecutionLogs).where(eq(aiExecutionLogs.companyId, companyId)).orderBy(desc(aiExecutionLogs.startedAt));
    return db.select().from(aiExecutionLogs).orderBy(desc(aiExecutionLogs.startedAt));
  }

  async getAiExecutionLogsPaginated(companyId: string | null | undefined, page: number, limit: number): Promise<PaginatedResult<AiExecutionLog>> {
    const cond = companyId ? eq(aiExecutionLogs.companyId, companyId) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(aiExecutionLogs).where(cond);
    const data = await db.select().from(aiExecutionLogs).where(cond).orderBy(desc(aiExecutionLogs.startedAt)).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async getAiExecutionLog(id: string): Promise<AiExecutionLog | undefined> {
    const [log] = await db.select().from(aiExecutionLogs).where(eq(aiExecutionLogs.id, id));
    return log;
  }

  async getChildExecutionLogs(parentLogId: string): Promise<AiExecutionLog[]> {
    return db.select().from(aiExecutionLogs).where(eq(aiExecutionLogs.parentLogId, parentLogId)).orderBy(aiExecutionLogs.stepIndex);
  }

  async createAiExecutionLog(log: InsertAiExecutionLog): Promise<AiExecutionLog> {
    const [created] = await db.insert(aiExecutionLogs).values(log).returning();
    return created;
  }

  async updateAiExecutionLog(id: string, data: Partial<AiExecutionLog>): Promise<AiExecutionLog | undefined> {
    const [updated] = await db.update(aiExecutionLogs).set(data).where(eq(aiExecutionLogs.id, id)).returning();
    return updated;
  }

  async getPublishedWorkflows(): Promise<AiOrchestratorWorkflow[]> {
    return db.select().from(aiOrchestratorWorkflows).where(eq(aiOrchestratorWorkflows.publishStatus, "published"));
  }

  async getWorkflowSubscriptions(workflowId: string): Promise<WorkflowSubscription[]> {
    return db.select().from(workflowSubscriptions).where(eq(workflowSubscriptions.workflowId, workflowId));
  }

  async getWorkflowSubscriptionsByCompany(companyId: string): Promise<WorkflowSubscription[]> {
    return db.select().from(workflowSubscriptions).where(eq(workflowSubscriptions.companyId, companyId));
  }

  async createWorkflowSubscription(sub: InsertWorkflowSubscription): Promise<WorkflowSubscription> {
    const [created] = await db.insert(workflowSubscriptions).values(sub).returning();
    return created;
  }

  async deleteWorkflowSubscription(workflowId: string, companyId: string): Promise<void> {
    await db.delete(workflowSubscriptions).where(
      and(eq(workflowSubscriptions.workflowId, workflowId), eq(workflowSubscriptions.companyId, companyId))
    );
  }

  async getPublishedPayrollConfigs(): Promise<CountryPayrollConfig[]> {
    return db.select().from(countryPayrollConfigs).where(eq(countryPayrollConfigs.publishStatus, "published"));
  }

  async getPayrollConfigSubscriptions(configId: string): Promise<PayrollConfigSubscription[]> {
    return db.select().from(payrollConfigSubscriptions).where(eq(payrollConfigSubscriptions.configId, configId));
  }

  async getPayrollConfigSubscriptionsByCompany(companyId: string): Promise<PayrollConfigSubscription[]> {
    return db.select().from(payrollConfigSubscriptions).where(eq(payrollConfigSubscriptions.companyId, companyId));
  }

  async createPayrollConfigSubscription(sub: InsertPayrollConfigSubscription): Promise<PayrollConfigSubscription> {
    const [created] = await db.insert(payrollConfigSubscriptions).values(sub).returning();
    return created;
  }

  async deletePayrollConfigSubscription(configId: string, companyId: string): Promise<void> {
    await db.delete(payrollConfigSubscriptions).where(
      and(eq(payrollConfigSubscriptions.configId, configId), eq(payrollConfigSubscriptions.companyId, companyId))
    );
  }

  async getSubCompanies(parentCompanyId: string): Promise<Company[]> {
    return db.select().from(companies).where(eq(companies.parentCompanyId, parentCompanyId));
  }

  async getOrchestratorRoleMappings(companyId: string): Promise<OrchestratorRoleMapping[]> {
    return db.select().from(orchestratorRoleMappings).where(eq(orchestratorRoleMappings.companyId, companyId));
  }

  async getOrchestratorRoleMappingsByWorkflow(workflowId: string, companyId: string): Promise<OrchestratorRoleMapping[]> {
    return db.select().from(orchestratorRoleMappings).where(
      and(eq(orchestratorRoleMappings.workflowId, workflowId), eq(orchestratorRoleMappings.companyId, companyId))
    );
  }

  async createOrchestratorRoleMapping(mapping: InsertOrchestratorRoleMapping): Promise<OrchestratorRoleMapping> {
    const [created] = await db.insert(orchestratorRoleMappings).values(mapping).returning();
    return created;
  }

  async deleteOrchestratorRoleMapping(id: string): Promise<void> {
    await db.delete(orchestratorRoleMappings).where(eq(orchestratorRoleMappings.id, id));
  }

  async getResourceAccessMappings(companyId: string): Promise<ResourceAccessMapping[]> {
    return db.select().from(resourceAccessMappings).where(eq(resourceAccessMappings.companyId, companyId));
  }

  async getResourceAccessMappingsByType(companyId: string, resourceType: string): Promise<ResourceAccessMapping[]> {
    return db.select().from(resourceAccessMappings).where(
      and(eq(resourceAccessMappings.companyId, companyId), eq(resourceAccessMappings.resourceType, resourceType))
    );
  }

  async createResourceAccessMapping(mapping: InsertResourceAccessMapping): Promise<ResourceAccessMapping> {
    const [created] = await db.insert(resourceAccessMappings).values(mapping).returning();
    return created;
  }

  async deleteResourceAccessMapping(id: string): Promise<void> {
    await db.delete(resourceAccessMappings).where(eq(resourceAccessMappings.id, id));
  }

  async deleteResourceAccessMappingScoped(id: string, companyId: string): Promise<void> {
    await db.delete(resourceAccessMappings).where(
      and(eq(resourceAccessMappings.id, id), eq(resourceAccessMappings.companyId, companyId))
    );
  }

  async deleteResourceAccessMappingsByResource(companyId: string, resourceType: string, resourceId: string): Promise<void> {
    await db.delete(resourceAccessMappings).where(
      and(
        eq(resourceAccessMappings.companyId, companyId),
        eq(resourceAccessMappings.resourceType, resourceType),
        eq(resourceAccessMappings.resourceId, resourceId)
      )
    );
  }

  async getNotifications(companyId?: string): Promise<Notification[]> {
    if (companyId) {
      return db.select().from(notifications).where(eq(notifications.companyId, companyId)).orderBy(desc(notifications.createdAt));
    }
    return db.select().from(notifications).orderBy(desc(notifications.createdAt));
  }

  async getNotificationsPaginated(companyId: string | undefined, page: number, limit: number): Promise<PaginatedResult<Notification>> {
    const cond = companyId ? eq(notifications.companyId, companyId) : undefined;
    const [{ total }] = await db.select({ total: count() }).from(notifications).where(cond);
    const data = await db.select().from(notifications).where(cond).orderBy(desc(notifications.createdAt)).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async createNotification(notification: InsertNotification): Promise<Notification> {
    const [created] = await db.insert(notifications).values(notification).returning();
    return created;
  }

  async markNotificationRead(id: string): Promise<void> {
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
  }

  async deleteNotification(id: string): Promise<void> {
    await db.delete(notifications).where(eq(notifications.id, id));
  }

  async getAccountTransactions(companyId: string): Promise<AccountTransaction[]> {
    return db.select().from(accountTransactions).where(eq(accountTransactions.companyId, companyId)).orderBy(desc(accountTransactions.createdAt));
  }

  async getAccountTransactionsPaginated(companyId: string, page: number, limit: number): Promise<PaginatedResult<AccountTransaction>> {
    const cond = eq(accountTransactions.companyId, companyId);
    const [{ total }] = await db.select({ total: count() }).from(accountTransactions).where(cond);
    const data = await db.select().from(accountTransactions).where(cond).orderBy(desc(accountTransactions.createdAt)).limit(limit).offset((page - 1) * limit);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async createAccountTransaction(tx: InsertAccountTransaction): Promise<AccountTransaction> {
    const [created] = await db.insert(accountTransactions).values(tx).returning();
    return created;
  }

  async getAutopayCards(companyId: string): Promise<AutopayCard[]> {
    return db.select().from(autopayCards).where(eq(autopayCards.companyId, companyId)).orderBy(desc(autopayCards.createdAt));
  }

  async getAutopayCard(id: string): Promise<AutopayCard | undefined> {
    const [card] = await db.select().from(autopayCards).where(eq(autopayCards.id, id));
    return card;
  }

  async createAutopayCard(card: InsertAutopayCard): Promise<AutopayCard> {
    const [created] = await db.insert(autopayCards).values(card).returning();
    return created;
  }

  async updateAutopayCard(id: string, card: Partial<InsertAutopayCard>): Promise<AutopayCard | undefined> {
    const [updated] = await db.update(autopayCards).set({ ...card, updatedAt: new Date() }).where(eq(autopayCards.id, id)).returning();
    return updated;
  }

  async deleteAutopayCard(id: string): Promise<void> {
    await db.delete(autopayCards).where(eq(autopayCards.id, id));
  }

  async getAutopaySettings(companyId: string): Promise<AutopaySettings | undefined> {
    const [settings] = await db.select().from(autopaySettings).where(eq(autopaySettings.companyId, companyId));
    return settings;
  }

  async upsertAutopaySettings(settings: InsertAutopaySettings): Promise<AutopaySettings> {
    const existing = await this.getAutopaySettings(settings.companyId);
    if (existing) {
      const [updated] = await db.update(autopaySettings).set({ ...settings, updatedAt: new Date() }).where(eq(autopaySettings.id, existing.id)).returning();
      return updated;
    }
    const [created] = await db.insert(autopaySettings).values(settings).returning();
    return created;
  }
  async getCreditNotes(companyId: string): Promise<CreditNote[]> {
    return db.select().from(creditNotes).where(eq(creditNotes.companyId, companyId)).orderBy(desc(creditNotes.createdAt));
  }

  async getCreditNote(id: string): Promise<CreditNote | undefined> {
    const [note] = await db.select().from(creditNotes).where(eq(creditNotes.id, id));
    return note;
  }

  async createCreditNote(note: InsertCreditNote): Promise<CreditNote> {
    const [created] = await db.insert(creditNotes).values(note).returning();
    return created;
  }

  async updateCreditNote(id: string, data: Partial<InsertCreditNote>): Promise<CreditNote | undefined> {
    const [updated] = await db.update(creditNotes).set(data).where(eq(creditNotes.id, id)).returning();
    return updated;
  }

  async getCommandCentreAlerts(companyId: string): Promise<CommandCentreAlert[]> {
    return db.select().from(commandCentreAlerts).where(eq(commandCentreAlerts.companyId, companyId)).orderBy(desc(commandCentreAlerts.createdAt));
  }

  async getCommandCentreAlert(id: string): Promise<CommandCentreAlert | undefined> {
    const [alert] = await db.select().from(commandCentreAlerts).where(eq(commandCentreAlerts.id, id));
    return alert;
  }

  async createCommandCentreAlert(alert: InsertCommandCentreAlert): Promise<CommandCentreAlert> {
    const [created] = await db.insert(commandCentreAlerts).values(alert).returning();
    return created;
  }

  async updateCommandCentreAlert(id: string, data: Partial<InsertCommandCentreAlert>): Promise<CommandCentreAlert | undefined> {
    const [updated] = await db.update(commandCentreAlerts).set(data).where(eq(commandCentreAlerts.id, id)).returning();
    return updated;
  }

  async getSalaryAdvances(companyId?: string | null): Promise<SalaryAdvance[]> {
    if (companyId) return db.select().from(salaryAdvances).where(eq(salaryAdvances.companyId, companyId)).orderBy(desc(salaryAdvances.requestedAt));
    return db.select().from(salaryAdvances).orderBy(desc(salaryAdvances.requestedAt));
  }
  async getSalaryAdvancesByEmployee(employeeId: string): Promise<SalaryAdvance[]> {
    return db.select().from(salaryAdvances).where(eq(salaryAdvances.employeeId, employeeId)).orderBy(desc(salaryAdvances.requestedAt));
  }
  async createSalaryAdvance(advance: InsertSalaryAdvance): Promise<SalaryAdvance> {
    const [created] = await db.insert(salaryAdvances).values(advance).returning();
    return created;
  }

  async getPayrollAdjustments(companyId?: string | null): Promise<PayrollAdjustment[]> {
    if (companyId) return db.select().from(payrollAdjustments).where(eq(payrollAdjustments.companyId, companyId)).orderBy(desc(payrollAdjustments.createdAt));
    return db.select().from(payrollAdjustments).orderBy(desc(payrollAdjustments.createdAt));
  }
  async getPayrollAdjustmentsByEmployee(employeeId: string): Promise<PayrollAdjustment[]> {
    return db.select().from(payrollAdjustments).where(eq(payrollAdjustments.employeeId, employeeId)).orderBy(desc(payrollAdjustments.createdAt));
  }
  async createPayrollAdjustment(adj: InsertPayrollAdjustment): Promise<PayrollAdjustment> {
    const [created] = await db.insert(payrollAdjustments).values(adj).returning();
    return created;
  }

  async getCommandCentreInstructions(companyId: string): Promise<CommandCentreInstructions | undefined> {
    const [row] = await db.select().from(commandCentreInstructions).where(eq(commandCentreInstructions.companyId, companyId));
    return row;
  }
  async upsertCommandCentreInstructions(companyId: string, instructions: string, updatedBy?: string): Promise<CommandCentreInstructions> {
    const existing = await this.getCommandCentreInstructions(companyId);
    if (existing) {
      const [updated] = await db.update(commandCentreInstructions)
        .set({ instructions, updatedAt: new Date(), updatedBy: updatedBy ?? null })
        .where(eq(commandCentreInstructions.companyId, companyId))
        .returning();
      return updated;
    }
    const [created] = await db.insert(commandCentreInstructions)
      .values({ companyId, instructions, updatedBy: updatedBy ?? null })
      .returning();
    return created;
  }

  // ── Employee Pay Components ────────────────────────────────────────────────

  async getEmployeePayComponents(employeeId: string, companyId?: string): Promise<EmployeePayComponent[]> {
    const conditions = companyId
      ? and(eq(employeePayComponents.employeeId, employeeId), eq(employeePayComponents.companyId, companyId))
      : eq(employeePayComponents.employeeId, employeeId);
    return db.select().from(employeePayComponents).where(conditions).orderBy(employeePayComponents.effectiveDate);
  }

  async getEmployeePayComponentsByCompany(companyId: string): Promise<EmployeePayComponent[]> {
    return db.select().from(employeePayComponents)
      .where(eq(employeePayComponents.companyId, companyId))
      .orderBy(employeePayComponents.employeeId, employeePayComponents.effectiveDate);
  }

  async upsertEmployeePayComponents(components: InsertEmployeePayComponent[]): Promise<EmployeePayComponent[]> {
    if (components.length === 0) return [];
    const inserted: EmployeePayComponent[] = [];
    for (const comp of components) {
      const [row] = await db.insert(employeePayComponents).values(comp).returning();
      inserted.push(row);
    }
    return inserted;
  }

  async deactivateEmployeePayComponents(employeeId: string, companyId: string): Promise<void> {
    await db.update(employeePayComponents)
      .set({ isActive: false })
      .where(and(eq(employeePayComponents.employeeId, employeeId), eq(employeePayComponents.companyId, companyId)));
  }

  // ── Pay Transactions ────────────────────────────────────────────────────────

  async getPayTransactions(companyId: string, payMonth?: string, payYear?: number): Promise<PayTransaction[]> {
    let cond: any = eq(payTransactions.companyId, companyId);
    if (payMonth && payYear) {
      cond = and(cond, eq(payTransactions.payMonth, payMonth), eq(payTransactions.payYear, payYear));
    } else if (payMonth) {
      cond = and(cond, eq(payTransactions.payMonth, payMonth));
    } else if (payYear) {
      cond = and(cond, eq(payTransactions.payYear, payYear));
    }
    return db.select().from(payTransactions).where(cond).orderBy(desc(payTransactions.createdAt));
  }

  async getPayTransactionByEmployee(employeeId: string, payMonth: string, payYear: number, transactionType = "salary"): Promise<PayTransaction | undefined> {
    const [row] = await db.select().from(payTransactions).where(
      and(
        eq(payTransactions.employeeId, employeeId),
        eq(payTransactions.payMonth, payMonth),
        eq(payTransactions.payYear, payYear),
        eq(payTransactions.transactionType, transactionType),
      )
    );
    return row;
  }

  async createPayTransaction(tx: InsertPayTransaction): Promise<PayTransaction> {
    const [row] = await db.insert(payTransactions).values(tx).returning();
    return row;
  }

  async updatePayTransactionStatus(id: string, status: string, processedBy?: string): Promise<PayTransaction> {
    const [row] = await db.update(payTransactions)
      .set({ status, processedAt: new Date(), ...(processedBy ? { processedBy } : {}) })
      .where(eq(payTransactions.id, id))
      .returning();
    return row;
  }

  // ── Pay Items ────────────────────────────────────────────────────────────────

  async getPayItemsByTransaction(payTransactionId: string): Promise<PayItem[]> {
    return db.select().from(payItems).where(eq(payItems.payTransactionId, payTransactionId));
  }

  async getPayItemsByEmployee(employeeId: string, companyId: string, payMonth?: string, payYear?: number): Promise<PayItem[]> {
    // Join through pay_transactions to filter by month/year
    const txList = await this.getPayTransactions(companyId, payMonth, payYear);
    const empTx = txList.filter(t => t.employeeId === employeeId);
    if (empTx.length === 0) return [];
    const txIds = empTx.map(t => t.id);
    const results: PayItem[] = [];
    for (const txId of txIds) {
      const items = await this.getPayItemsByTransaction(txId);
      results.push(...items);
    }
    return results;
  }

  async upsertPayItems(items: InsertPayItem[]): Promise<PayItem[]> {
    if (items.length === 0) return [];
    const inserted: PayItem[] = [];
    for (const item of items) {
      const [row] = await db.insert(payItems).values(item).returning();
      inserted.push(row);
    }
    return inserted;
  }

  // ── Pricing Config ────────────────────────────────────────────────────────────

  async getPricingConfig(): Promise<PricingConfig | undefined> {
    const [row] = await db.select().from(pricingConfig).where(eq(pricingConfig.id, 1));
    return row;
  }

  async upsertPricingConfig(data: InsertPricingConfig): Promise<PricingConfig> {
    const [row] = await db
      .insert(pricingConfig)
      .values({ ...data, id: 1, updatedAt: new Date() })
      .onConflictDoUpdate({ target: pricingConfig.id, set: { ...data, updatedAt: new Date() } })
      .returning();
    return row;
  }

  // ── Integration Folders ───────────────────────────────────────────────────────

  async getFolders(companyId?: string | null): Promise<IntegrationFolder[]> {
    if (companyId) return db.select().from(integrationFolders).where(eq(integrationFolders.companyId, companyId)).orderBy(integrationFolders.name);
    return db.select().from(integrationFolders).orderBy(integrationFolders.name);
  }

  async createFolder(data: InsertIntegrationFolder): Promise<IntegrationFolder> {
    const [row] = await db.insert(integrationFolders).values(data).returning();
    return row;
  }

  async updateFolder(id: string, data: Partial<InsertIntegrationFolder>): Promise<IntegrationFolder | undefined> {
    const [row] = await db.update(integrationFolders).set(data).where(eq(integrationFolders.id, id)).returning();
    return row;
  }

  async deleteFolder(id: string): Promise<void> {
    // Unassign integrations in this folder before deleting
    await db.update(integrations).set({ folderId: null }).where(eq(integrations.folderId, id));
    await db.delete(integrationFolders).where(eq(integrationFolders.id, id));
  }

  // ── Integrations ─────────────────────────────────────────────────────────────

  // Secret auth fields (keys, tokens, passwords) are stored encrypted and returned decrypted.
  async getIntegrations(companyId?: string | null): Promise<Integration[]> {
    const rows = companyId
      ? await db.select().from(integrations).where(eq(integrations.companyId, companyId)).orderBy(desc(integrations.createdAt))
      : await db.select().from(integrations).orderBy(desc(integrations.createdAt));
    return rows.map(openIntegration);
  }

  async getIntegration(id: string): Promise<Integration | undefined> {
    const [row] = await db.select().from(integrations).where(eq(integrations.id, id));
    return row ? openIntegration(row) : row;
  }

  async createIntegration(integration: InsertIntegration): Promise<Integration> {
    const [row] = await db.insert(integrations).values({ ...integration, authConfig: sealSecrets(integration.authConfig) }).returning();
    return openIntegration(row);
  }

  async updateIntegration(id: string, data: Partial<InsertIntegration>): Promise<Integration | undefined> {
    const values = { ...data, ...(data.authConfig !== undefined ? { authConfig: sealSecrets(data.authConfig) } : {}) };
    const [row] = await db.update(integrations)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(integrations.id, id))
      .returning();
    return row ? openIntegration(row) : row;
  }

  async deleteIntegration(id: string): Promise<void> {
    await db.delete(integrations).where(eq(integrations.id, id));
  }

  // ── Integration Logs ─────────────────────────────────────────────────────────

  async getIntegrationLogs(integrationId?: string, companyId?: string | null): Promise<IntegrationLog[]> {
    const conditions = [];
    if (integrationId) conditions.push(eq(integrationLogs.integrationId, integrationId));
    if (companyId) conditions.push(eq(integrationLogs.companyId, companyId));
    if (conditions.length > 0) {
      return db.select().from(integrationLogs).where(and(...conditions)).orderBy(desc(integrationLogs.createdAt));
    }
    return db.select().from(integrationLogs).orderBy(desc(integrationLogs.createdAt));
  }

  async createIntegrationLog(log: InsertIntegrationLog): Promise<IntegrationLog> {
    const [row] = await db.insert(integrationLogs).values(log).returning();
    return row;
  }

  // ── Custom Apps ───────────────────────────────────────────────────────────────

  async getCustomApps(companyId?: string | null): Promise<CustomApp[]> {
    if (companyId) return db.select().from(customApps).where(eq(customApps.companyId, companyId)).orderBy(desc(customApps.createdAt));
    return db.select().from(customApps).orderBy(desc(customApps.createdAt));
  }

  async getCustomApp(id: string): Promise<CustomApp | undefined> {
    const [row] = await db.select().from(customApps).where(eq(customApps.id, id));
    return row;
  }

  async createCustomApp(app: InsertCustomApp): Promise<CustomApp> {
    const [row] = await db.insert(customApps).values(app).returning();
    return row;
  }

  async updateCustomApp(id: string, data: Partial<InsertCustomApp>): Promise<CustomApp | undefined> {
    const [row] = await db.update(customApps).set(data).where(eq(customApps.id, id)).returning();
    return row;
  }

  async deleteCustomApp(id: string): Promise<void> {
    await db.delete(customApps).where(eq(customApps.id, id));
  }

  // ── Data Repositories ─────────────────────────────────────────────────────

  async getDataRepositories(companyId: string): Promise<DataRepository[]> {
    return db.select().from(dataRepositories).where(eq(dataRepositories.companyId, companyId)).orderBy(desc(dataRepositories.createdAt));
  }

  async getDataRepository(id: string): Promise<DataRepository | undefined> {
    const [row] = await db.select().from(dataRepositories).where(eq(dataRepositories.id, id));
    return row;
  }

  async createDataRepository(data: InsertDataRepository): Promise<DataRepository> {
    const [row] = await db.insert(dataRepositories).values(data).returning();
    return row;
  }

  async updateDataRepository(id: string, data: Partial<InsertDataRepository>): Promise<DataRepository | undefined> {
    const [row] = await db.update(dataRepositories).set({ ...data, updatedAt: new Date() }).where(eq(dataRepositories.id, id)).returning();
    return row;
  }

  async deleteDataRepository(id: string): Promise<void> {
    await db.delete(dataRepositorySchemas).where(eq(dataRepositorySchemas.repositoryId, id));
    await db.delete(dataRepositories).where(eq(dataRepositories.id, id));
  }

  // ── Data Repository Schemas ───────────────────────────────────────────────

  async getDataRepositorySchemas(repositoryId: string): Promise<DataRepositorySchemaItem[]> {
    return db.select().from(dataRepositorySchemas).where(eq(dataRepositorySchemas.repositoryId, repositoryId)).orderBy(dataRepositorySchemas.tableName);
  }

  async upsertDataRepositorySchemaItem(data: InsertDataRepositorySchemaItem): Promise<DataRepositorySchemaItem> {
    const [row] = await db.insert(dataRepositorySchemas).values(data).returning();
    return row;
  }

  async updateDataRepositorySchemaItem(id: string, data: Partial<InsertDataRepositorySchemaItem>): Promise<DataRepositorySchemaItem | undefined> {
    const [row] = await db.update(dataRepositorySchemas).set(data).where(eq(dataRepositorySchemas.id, id)).returning();
    return row;
  }

  async deleteDataRepositorySchemas(repositoryId: string): Promise<void> {
    await db.delete(dataRepositorySchemas).where(eq(dataRepositorySchemas.repositoryId, repositoryId));
  }

  // ── Data Lakes ────────────────────────────────────────────────────────────

  async getDataLakes(repositoryId: string): Promise<DataLake[]> {
    return db.select().from(dataLakes).where(eq(dataLakes.repositoryId, repositoryId)).orderBy(desc(dataLakes.createdAt));
  }

  async getAllDataLakes(companyId: string): Promise<DataLake[]> {
    return db.select().from(dataLakes).where(eq(dataLakes.companyId, companyId)).orderBy(desc(dataLakes.createdAt));
  }

  async getDataLake(id: string): Promise<DataLake | undefined> {
    const [row] = await db.select().from(dataLakes).where(eq(dataLakes.id, id));
    return row;
  }

  async createDataLake(data: InsertDataLake): Promise<DataLake> {
    const [row] = await db.insert(dataLakes).values(data).returning();
    return row;
  }

  async updateDataLake(id: string, data: Partial<InsertDataLake>): Promise<DataLake | undefined> {
    const [row] = await db.update(dataLakes).set({ ...data, updatedAt: new Date() }).where(eq(dataLakes.id, id)).returning();
    return row;
  }

  async deleteDataLake(id: string): Promise<void> {
    await db.delete(dataLakes).where(eq(dataLakes.id, id));
  }

  // ── Data Lake Sync Schedules ──────────────────────────────────────────────

  async getDataLakeSyncSchedules(lakeId: string): Promise<DataLakeSyncSchedule[]> {
    return db.select().from(dataLakeSyncSchedules).where(eq(dataLakeSyncSchedules.lakeId, lakeId)).orderBy(desc(dataLakeSyncSchedules.createdAt));
  }

  async getAllActiveDataLakeSyncSchedules(): Promise<DataLakeSyncSchedule[]> {
    return db.select().from(dataLakeSyncSchedules).where(eq(dataLakeSyncSchedules.isActive, true)).orderBy(asc(dataLakeSyncSchedules.createdAt));
  }

  async createDataLakeSyncSchedule(data: InsertDataLakeSyncSchedule): Promise<DataLakeSyncSchedule> {
    const [row] = await db.insert(dataLakeSyncSchedules).values(data).returning();
    return row;
  }

  async updateDataLakeSyncSchedule(id: string, data: Partial<InsertDataLakeSyncSchedule>): Promise<DataLakeSyncSchedule | undefined> {
    const [row] = await db.update(dataLakeSyncSchedules).set({ ...data, updatedAt: new Date() }).where(eq(dataLakeSyncSchedules.id, id)).returning();
    return row;
  }

  // ── Data Insight Queries ──────────────────────────────────────────────────

  async createDataInsightQuery(data: InsertDataInsightQuery): Promise<DataInsightQuery> {
    const [row] = await db.insert(dataInsightQueries).values(data).returning();
    return row;
  }

  async getDataInsightHistory(companyId: string, userId: string, limit = 3): Promise<DataInsightQuery[]> {
    return db.select().from(dataInsightQueries)
      .where(and(eq(dataInsightQueries.companyId, companyId), eq(dataInsightQueries.userId, userId)))
      .orderBy(desc(dataInsightQueries.createdAt))
      .limit(limit);
  }

  async updateDataInsightQuery(id: string, data: Partial<InsertDataInsightQuery>): Promise<DataInsightQuery | undefined> {
    const [row] = await db.update(dataInsightQueries).set(data).where(eq(dataInsightQueries.id, id)).returning();
    return row;
  }

  async deleteDataInsightQuery(id: string, companyId: string): Promise<void> {
    await db.delete(dataInsightQueries).where(
      and(eq(dataInsightQueries.id, id), eq(dataInsightQueries.companyId, companyId))
    );
  }

  async getDataInsightQueryById(id: string): Promise<DataInsightQuery | undefined> {
    const [row] = await db.select().from(dataInsightQueries).where(eq(dataInsightQueries.id, id));
    return row;
  }

  // ── Insight Report Schedules ───────────────────────────────────────────────

  async getInsightReportSchedules(companyId: string): Promise<InsightReportSchedule[]> {
    return db.select().from(insightReportSchedules)
      .where(eq(insightReportSchedules.companyId, companyId))
      .orderBy(desc(insightReportSchedules.createdAt));
  }

  async createInsightReportSchedule(data: InsertInsightReportSchedule): Promise<InsightReportSchedule> {
    const [row] = await db.insert(insightReportSchedules).values(data).returning();
    return row;
  }

  async updateInsightReportSchedule(id: string, data: Partial<InsertInsightReportSchedule>): Promise<InsightReportSchedule | undefined> {
    const [row] = await db.update(insightReportSchedules).set(data as any).where(eq(insightReportSchedules.id, id)).returning();
    return row;
  }

  async deleteInsightReportSchedule(id: string, companyId: string): Promise<void> {
    await db.delete(insightReportSchedules).where(
      and(eq(insightReportSchedules.id, id), eq(insightReportSchedules.companyId, companyId))
    );
  }

  async getDueInsightSchedules(): Promise<InsightReportSchedule[]> {
    const now = new Date();
    return db.select().from(insightReportSchedules)
      .where(and(
        eq(insightReportSchedules.status, "active"),
        lte(insightReportSchedules.nextRunAt, now),
      ));
  }

  // ── Data Semantic Entities ─────────────────────────────────────────────────

  async getDataSemanticEntities(repositoryId: string): Promise<DataSemanticEntity[]> {
    return db.select().from(dataSemanticEntities).where(eq(dataSemanticEntities.repositoryId, repositoryId)).orderBy(dataSemanticEntities.entityType, dataSemanticEntities.entityName);
  }

  async createDataSemanticEntity(data: InsertDataSemanticEntity): Promise<DataSemanticEntity> {
    const [row] = await db.insert(dataSemanticEntities).values(data).returning();
    return row;
  }

  async deleteDataSemanticEntities(repositoryId: string): Promise<void> {
    await db.delete(dataSemanticEntities).where(eq(dataSemanticEntities.repositoryId, repositoryId));
  }

  async getDataSemanticEntitiesByLayer(layerId: string): Promise<DataSemanticEntity[]> {
    return db.select().from(dataSemanticEntities).where(eq(dataSemanticEntities.layerId, layerId)).orderBy(dataSemanticEntities.entityType, dataSemanticEntities.entityName);
  }

  async deleteDataSemanticEntitiesByLayer(layerId: string): Promise<void> {
    await db.delete(dataSemanticEntities).where(eq(dataSemanticEntities.layerId, layerId));
  }

  async updateDataSemanticEntity(id: string, data: {
    businessName?: string;
    description?: string;
    sourceTables?: string[];
    columns?: any[];
    relationships?: any[];
    approved?: boolean;
  }): Promise<DataSemanticEntity | undefined> {
    const sets: string[] = [];
    const vals: any[] = [];
    let idx = 1;
    if (data.businessName !== undefined) { sets.push(`business_name = $${idx++}`); vals.push(data.businessName); }
    if (data.description !== undefined) { sets.push(`description = $${idx++}`); vals.push(data.description); }
    if (data.sourceTables !== undefined) { sets.push(`source_tables = $${idx++}`); vals.push(JSON.stringify(data.sourceTables)); }
    if (data.columns !== undefined) { sets.push(`columns = $${idx++}`); vals.push(JSON.stringify(data.columns)); }
    if (data.relationships !== undefined) { sets.push(`relationships = $${idx++}`); vals.push(JSON.stringify(data.relationships)); }
    if (data.approved !== undefined) {
      sets.push(`approved = $${idx++}`); vals.push(data.approved);
      sets.push(`approved_at = $${idx++}`); vals.push(data.approved ? new Date() : null);
    }
    if (sets.length === 0) return undefined;
    vals.push(id);
    const client = await pool.connect();
    try {
      const result = await client.query(
        `UPDATE data_semantic_entities SET ${sets.join(", ")} WHERE id = $${idx} RETURNING *`,
        vals
      );
      return result.rows[0] as DataSemanticEntity;
    } finally {
      client.release();
    }
  }

  // ── Data Semantic Layers ────────────────────────────────────────────────────

  async getDataSemanticLayers(repositoryId: string): Promise<DataSemanticLayer[]> {
    return db.select().from(dataSemanticLayers).where(eq(dataSemanticLayers.repositoryId, repositoryId)).orderBy(desc(dataSemanticLayers.createdAt));
  }

  async getAllDataSemanticLayers(companyId: string): Promise<Array<DataSemanticLayer & { repoName: string; dbType: string }>> {
    const result = await db.select({ layer: dataSemanticLayers, repoName: dataRepositories.name, dbType: dataRepositories.dbType })
      .from(dataSemanticLayers)
      .innerJoin(dataRepositories, eq(dataSemanticLayers.repositoryId, dataRepositories.id))
      .where(eq(dataRepositories.companyId, companyId))
      .orderBy(desc(dataSemanticLayers.createdAt));
    return result.map(r => ({ ...r.layer, repoName: r.repoName, dbType: r.dbType }));
  }

  async getDataSemanticLayer(id: string): Promise<DataSemanticLayer | undefined> {
    const [row] = await db.select().from(dataSemanticLayers).where(eq(dataSemanticLayers.id, id));
    return row;
  }

  async createDataSemanticLayer(data: InsertDataSemanticLayer): Promise<DataSemanticLayer> {
    const client = await pool.connect();
    try {
      const result = await client.query(
        `INSERT INTO data_semantic_layers (repository_id, name, description, business_context, analytical_focus, status)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [data.repositoryId, data.name, data.description ?? null, data.businessContext ?? null, data.analyticalFocus ?? null, data.status ?? "draft"]
      );
      return result.rows[0] as DataSemanticLayer;
    } finally {
      client.release();
    }
  }

  async updateDataSemanticLayer(id: string, data: Partial<InsertDataSemanticLayer>): Promise<DataSemanticLayer | undefined> {
    const sets: string[] = [];
    const vals: any[] = [];
    let idx = 1;
    if (data.name !== undefined) { sets.push(`name = $${idx++}`); vals.push(data.name); }
    if (data.description !== undefined) { sets.push(`description = $${idx++}`); vals.push(data.description); }
    if (data.businessContext !== undefined) { sets.push(`business_context = $${idx++}`); vals.push(data.businessContext); }
    if (data.analyticalFocus !== undefined) { sets.push(`analytical_focus = $${idx++}`); vals.push(data.analyticalFocus); }
    if (data.status !== undefined) { sets.push(`status = $${idx++}`); vals.push(data.status); }
    if ((data as any).errorMessage !== undefined) { sets.push(`error_message = $${idx++}`); vals.push((data as any).errorMessage); }
    sets.push(`updated_at = NOW()`);
    if (sets.length === 1) return this.getDataSemanticLayer(id);
    vals.push(id);
    const client = await pool.connect();
    try {
      const result = await client.query(
        `UPDATE data_semantic_layers SET ${sets.join(", ")} WHERE id = $${idx} RETURNING *`,
        vals
      );
      return result.rows[0] as DataSemanticLayer | undefined;
    } finally {
      client.release();
    }
  }

  async deleteDataSemanticLayer(id: string): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query(`DELETE FROM data_semantic_entities WHERE layer_id = $1`, [id]);
      await client.query(`DELETE FROM data_semantic_layers WHERE id = $1`, [id]);
    } finally {
      client.release();
    }
  }

  // ─── Self-Healing ──────────────────────────────────────────────────
  async getSelfHealingRuns(): Promise<SelfHealingRun[]> {
    return db.select().from(selfHealingRuns).orderBy(desc(selfHealingRuns.startedAt));
  }
  async getSelfHealingRunsPaginated(page: number, limit: number): Promise<PaginatedResult<SelfHealingRun>> {
    const rows = await db.select().from(selfHealingRuns).orderBy(desc(selfHealingRuns.startedAt));
    const total = rows.length;
    return { data: rows.slice((page - 1) * limit, page * limit), total, page, limit, pages: Math.ceil(total / limit) };
  }
  async getSelfHealingRun(id: string): Promise<SelfHealingRun | undefined> {
    const [run] = await db.select().from(selfHealingRuns).where(eq(selfHealingRuns.id, id));
    return run;
  }
  async createSelfHealingRun(run: InsertSelfHealingRun): Promise<SelfHealingRun> {
    const [created] = await db.insert(selfHealingRuns).values(run).returning();
    return created;
  }
  async updateSelfHealingRun(id: string, data: Partial<SelfHealingRun>): Promise<SelfHealingRun | undefined> {
    const [updated] = await db.update(selfHealingRuns).set(data).where(eq(selfHealingRuns.id, id)).returning();
    return updated;
  }

  async getSelfHealingIssues(runId?: string | null): Promise<SelfHealingIssue[]> {
    if (runId) {
      return db.select().from(selfHealingIssues).where(eq(selfHealingIssues.runId, runId)).orderBy(desc(selfHealingIssues.createdAt));
    }
    return db.select().from(selfHealingIssues).orderBy(desc(selfHealingIssues.createdAt));
  }
  async getSelfHealingIssuesPaginated(runId: string | null, page: number, limit: number): Promise<PaginatedResult<SelfHealingIssue>> {
    let rows: SelfHealingIssue[];
    if (runId) {
      rows = await db.select().from(selfHealingIssues).where(eq(selfHealingIssues.runId, runId)).orderBy(desc(selfHealingIssues.createdAt));
    } else {
      rows = await db.select().from(selfHealingIssues).orderBy(desc(selfHealingIssues.createdAt));
    }
    const total = rows.length;
    return { data: rows.slice((page - 1) * limit, page * limit), total, page, limit, pages: Math.ceil(total / limit) };
  }
  async getSelfHealingIssue(id: string): Promise<SelfHealingIssue | undefined> {
    const [issue] = await db.select().from(selfHealingIssues).where(eq(selfHealingIssues.id, id));
    return issue;
  }
  async createSelfHealingIssue(issue: InsertSelfHealingIssue): Promise<SelfHealingIssue> {
    const [created] = await db.insert(selfHealingIssues).values(issue).returning();
    return created;
  }
  async updateSelfHealingIssue(id: string, data: Partial<SelfHealingIssue>): Promise<SelfHealingIssue | undefined> {
    const [updated] = await db.update(selfHealingIssues).set(data).where(eq(selfHealingIssues.id, id)).returning();
    return updated;
  }
  async deleteSelfHealingIssue(id: string): Promise<void> {
    await db.delete(selfHealingIssues).where(eq(selfHealingIssues.id, id));
  }
}

export const storage = new DatabaseStorage();
