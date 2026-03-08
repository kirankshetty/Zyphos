import { Switch, Route, Redirect, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/lib/auth";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import NotFound from "@/pages/not-found";
import LoginPage from "@/pages/login";
import Dashboard from "@/pages/dashboard";
import EmployeesPage from "@/pages/employees";
import LeavePage from "@/pages/leave";
import AttendancePage from "@/pages/attendance";
import RecruitmentPage from "@/pages/recruitment";
import PayrollPage from "@/pages/payroll";
import DataHandlingPage from "@/pages/data-handling";
import CompaniesPage from "@/pages/companies";
import RolesPage from "@/pages/roles";
import PlatformUsersPage from "@/pages/platform-users";
import AnnouncementsPage from "@/pages/announcements";
import ObservabilityPage from "@/pages/observability";
import CountryPayrollPage from "@/pages/country-payroll";
import InvoicingPage from "@/pages/invoicing";
import PaymentMethodsPage from "@/pages/payment-methods";
import HelpdeskPage from "@/pages/helpdesk";
import EmailServicePage from "@/pages/email-service";
import AiAgentsPage from "@/pages/ai-agents";
import OrchestratorPage from "@/pages/orchestrator";
import ExecutionLogsPage from "@/pages/execution-logs";
import CustomPagesPage from "@/pages/custom-pages";
import PageSectionsPage from "@/pages/page-sections";
import PageRenderer from "@/pages/page-renderer";
import SubCompaniesPage from "@/pages/sub-companies";
import CustomerProfilePage from "@/pages/customer-profile";
import AccountStatementPage from "@/pages/account-statement";
import PayNowPage from "@/pages/pay-now";
import AutoPayPage from "@/pages/auto-pay";
import BillingInvoicesPage from "@/pages/billing-invoices";
import BillingRecentTransactionsPage from "@/pages/billing-recent-transactions";
import BillingUsageDetailsPage from "@/pages/billing-usage-details";
import BillingCostDetailsPage from "@/pages/billing-cost-details";
import BillingInfraCreditsPage from "@/pages/billing-infra-credits";
import BillingCreditNotesPage from "@/pages/billing-credit-notes";
import NotificationsPage from "@/pages/notifications";
import CompanyLoginPage from "@/pages/company-login";
import { Skeleton } from "@/components/ui/skeleton";

const RESERVED_PATHS = [
  "/", "/super-admin", "/employees", "/leave", "/attendance", "/recruitment",
  "/payroll", "/data-handling", "/companies", "/roles", "/platform-users",
  "/announcements", "/observability", "/country-payroll", "/invoicing",
  "/payment-methods", "/helpdesk", "/email-service", "/ai-agents",
  "/orchestrator", "/execution-logs", "/custom-pages", "/page-sections", "/pages", "/sub-companies", "/customer-profile",
  "/account-statement", "/notifications", "/pay-now", "/auto-pay",
  "/billing/invoices", "/billing/recent-transactions", "/billing/usage-details",
  "/billing/cost-details", "/billing/infra-credits", "/billing/credit-notes", "/api",
];

function AuthenticatedLayout() {
  const { user, isLoading } = useAuth();
  const [location] = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Redirect to="/super-admin" />;
  }

  const isPlatformUser = !!(user as any)?._isPlatformUser;
  const SUPER_ADMIN_ONLY = ["/companies", "/observability", "/data-handling"];
  const PLATFORM_USER_ONLY = [
    "/employees", "/recruitment", "/leave", "/attendance", "/payroll",
    "/notifications", "/account-statement", "/customer-profile", "/sub-companies",
    "/pay-now", "/auto-pay", "/billing/invoices", "/billing/recent-transactions",
    "/billing/usage-details", "/billing/cost-details", "/billing/infra-credits", "/billing/credit-notes",
  ];
  const isSuperAdminOnlyRoute = SUPER_ADMIN_ONLY.some(p => location.startsWith(p));
  const isPlatformUserOnlyRoute = PLATFORM_USER_ONLY.some(p => location.startsWith(p));

  if (isPlatformUser && isSuperAdminOnlyRoute) {
    return <Redirect to="/" />;
  }

  if (!isPlatformUser && isPlatformUserOnlyRoute) {
    return <Redirect to="/companies" />;
  }

  if (!isPlatformUser && location === "/") {
    return <Redirect to="/companies" />;
  }

  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full">
        <AppSidebar />
        <div className="flex flex-col flex-1 overflow-hidden">
          <header className="flex items-center gap-2 p-2 border-b bg-background sticky top-0 z-50">
            <SidebarTrigger data-testid="button-sidebar-toggle" />
            <div className="flex-1" />
          </header>
          <main className="flex-1 overflow-y-auto">
            <Switch>
              <Route path="/" component={Dashboard} />
              <Route path="/employees" component={EmployeesPage} />
              <Route path="/leave" component={LeavePage} />
              <Route path="/attendance" component={AttendancePage} />
              <Route path="/recruitment" component={RecruitmentPage} />
              <Route path="/payroll" component={PayrollPage} />
              <Route path="/data-handling" component={DataHandlingPage} />
              <Route path="/companies" component={CompaniesPage} />
              <Route path="/roles" component={RolesPage} />
              <Route path="/platform-users" component={PlatformUsersPage} />
              <Route path="/announcements" component={AnnouncementsPage} />
              <Route path="/observability" component={ObservabilityPage} />
              <Route path="/country-payroll" component={CountryPayrollPage} />
              <Route path="/invoicing" component={InvoicingPage} />
              <Route path="/payment-methods" component={PaymentMethodsPage} />
              <Route path="/helpdesk" component={HelpdeskPage} />
              <Route path="/email-service" component={EmailServicePage} />
              <Route path="/ai-agents" component={AiAgentsPage} />
              <Route path="/orchestrator" component={OrchestratorPage} />
              <Route path="/execution-logs" component={ExecutionLogsPage} />
              <Route path="/custom-pages" component={CustomPagesPage} />
              <Route path="/page-sections" component={PageSectionsPage} />
              <Route path="/sub-companies" component={SubCompaniesPage} />
              <Route path="/customer-profile" component={CustomerProfilePage} />
              <Route path="/account-statement" component={AccountStatementPage} />
              <Route path="/pay-now" component={PayNowPage} />
              <Route path="/auto-pay" component={AutoPayPage} />
              <Route path="/billing/invoices" component={BillingInvoicesPage} />
              <Route path="/billing/recent-transactions" component={BillingRecentTransactionsPage} />
              <Route path="/billing/usage-details" component={BillingUsageDetailsPage} />
              <Route path="/billing/cost-details" component={BillingCostDetailsPage} />
              <Route path="/billing/infra-credits" component={BillingInfraCreditsPage} />
              <Route path="/billing/credit-notes" component={BillingCreditNotesPage} />
              <Route path="/notifications" component={NotificationsPage} />
              <Route path="/pages/:slug">
                {(params: { slug: string }) => <PageRenderer slug={params.slug} />}
              </Route>
              <Route component={NotFound} />
            </Switch>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function AppRoutes() {
  const { user, isLoading } = useAuth();
  const [location] = useLocation();

  if (location === "/super-admin") {
    if (isLoading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background">
          <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
        </div>
      );
    }
    if (user) {
      return <Redirect to="/" />;
    }
    return <LoginPage />;
  }

  const isCompanyLogin = location !== "/" && !RESERVED_PATHS.some(p => p !== "/" && location.startsWith(p)) && /^\/[a-zA-Z0-9_-]+$/.test(location);
  if (isCompanyLogin) {
    if (isLoading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background">
          <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
        </div>
      );
    }
    if (user) {
      return <Redirect to="/" />;
    }
    return <CompanyLoginPage />;
  }

  return <AuthenticatedLayout />;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <AppRoutes />
          <Toaster />
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
