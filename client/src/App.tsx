import { useEffect, useState } from "react";
import { Switch, Route, Redirect, useLocation, Link } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { applyTheme, saveThemeToStorage, type ThemeSettings } from "@/lib/theme";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/lib/auth";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Coins, Bell, AlertTriangle } from "lucide-react";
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
import PricingCalculatorPage from "@/pages/pricing-calculator";
import HelpdeskPage from "@/pages/helpdesk";
import EmailServicePage from "@/pages/email-service";
import AiAgentsPage from "@/pages/ai-agents";
import OrchestratorPage from "@/pages/orchestrator";
import ExecutionLogsPage from "@/pages/execution-logs";
import IntegratorsPage from "@/pages/integrators";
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
import CommandCentrePage from "@/pages/command-centre";
import PayrollCommandCentrePage from "@/pages/payroll-command-centre";
import ControlPanelPage from "@/pages/control-panel";
import TemplatesPage from "@/pages/templates";
import CompanyLoginPage from "@/pages/company-login";
import StandaloneAppPage from "@/pages/standalone-app";
import AccessControlPage from "@/pages/access-control";
import BiometricCapturePage from "@/pages/biometric-capture";
import { Skeleton } from "@/components/ui/skeleton";
import HomePage from "@/pages/home";
import SetupPasswordPage from "@/pages/setup-password";
import AppBuilderPage from "@/pages/app-builder";
import AppDetailPage from "@/pages/app-detail";
import AppStudioPage from "@/pages/app-studio";
import AppPreviewPage from "@/pages/app-preview";
import PortalThemePage from "@/pages/portal-theme";
import DataRepositoriesPage from "@/pages/data-repositories";
import DataInsightsPage from "@/pages/data-insights";
import DataLakesPage from "@/pages/data-lakes";
import SelfHealingPage from "@/pages/self-healing";
import AiModelsPage from "@/pages/ai-models";

const RESERVED_PATHS = [
  "/", "/super-admin", "/setup-password", "/employees", "/leave", "/attendance", "/recruitment",
  "/payroll", "/data-handling", "/companies", "/roles", "/platform-users",
  "/announcements", "/observability", "/ai-models", "/country-payroll", "/invoicing",
  "/payment-methods", "/helpdesk", "/email-service", "/ai-agents",
  "/orchestrator", "/execution-logs", "/integrators", "/custom-pages", "/page-sections", "/pages", "/sub-companies", "/customer-profile",
  "/templates", "/account-statement", "/notifications", "/pay-now", "/auto-pay",
  "/billing/invoices", "/billing/recent-transactions", "/billing/usage-details",
  "/billing/cost-details", "/billing/infra-credits", "/billing/credit-notes", "/command-centre", "/access-control", "/api",
  "/biometric-capture", "/payroll-command-centre", "/control-panel", "/pricing-calculator",
  "/app-builder", "/apps", "/app-preview", "/portal-theme",
  "/data-repositories", "/data-insights", "/data-lakes",
  "/self-healing",
];

function PlatformHeaderBar() {
  const { data: statementData } = useQuery<{ summary: { totalCredits: number }; company: { creditLimit: number } | null }>({
    queryKey: ["/api/account-statement"],
  });

  const { data: notifications = [] } = useQuery<Array<{ id: string; read: boolean }>>({
    queryKey: ["/api/notifications"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const availableCredits = statementData?.summary?.totalCredits ?? 0;
  const creditLimit = statementData?.company?.creditLimit ?? -100;
  const isNegative = availableCredits < 0;
  const isOverLimit = availableCredits < creditLimit;
  const unreadCount = notifications.filter((n: any) => !n.read).length;

  const bgClass = isOverLimit
    ? "bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-950/60"
    : isNegative
    ? "bg-orange-50 dark:bg-orange-950/40 border-orange-300 dark:border-orange-800 hover:bg-orange-100 dark:hover:bg-orange-950/60"
    : "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/60";
  const iconClass = isOverLimit ? "text-red-600 dark:text-red-400" : isNegative ? "text-orange-600 dark:text-orange-400" : "text-emerald-600 dark:text-emerald-400";
  const textClass = isOverLimit ? "text-red-700 dark:text-red-300" : isNegative ? "text-orange-700 dark:text-orange-300" : "text-emerald-700 dark:text-emerald-300";
  const subClass = isOverLimit ? "text-red-600/70 dark:text-red-400/70" : isNegative ? "text-orange-600/70 dark:text-orange-400/70" : "text-emerald-600/70 dark:text-emerald-400/70";

  return (
    <div className="flex items-center gap-2">
      <Link href={isNegative ? "/pay-now" : "/billing/infra-credits"}>
        <div
          className={`flex items-center gap-2 px-3 py-1.5 rounded-md border cursor-pointer transition-colors ${bgClass}`}
          data-testid="header-available-credits"
        >
          {isOverLimit ? (
            <AlertTriangle className={`w-4 h-4 ${iconClass}`} />
          ) : (
            <Coins className={`w-4 h-4 ${iconClass}`} />
          )}
          <span className={`text-sm font-semibold ${textClass}`}>
            ${availableCredits.toFixed(2)}
          </span>
          <span className={`text-xs hidden sm:inline ${subClass}`}>
            {isOverLimit ? "Over Limit!" : "Credits"}
          </span>
        </div>
      </Link>
      <Link href="/notifications">
        <Button variant="ghost" size="icon" className="relative h-9 w-9" data-testid="header-notifications-bell">
          <Bell className="w-4 h-4" />
          {unreadCount > 0 && (
            <span
              className="absolute -top-0.5 -right-0.5 flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold"
              data-testid="header-notifications-count"
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Button>
      </Link>
    </div>
  );
}

function ThemeLoader() {
  const { user } = useAuth();
  const isPlatformUser = !!(user as any)?._isPlatformUser;
  const { data: themeSettings } = useQuery<ThemeSettings>({
    queryKey: ["/api/my-theme"],
    enabled: isPlatformUser,
    staleTime: Infinity,
  });
  useEffect(() => {
    if (themeSettings && Object.keys(themeSettings).length > 0) {
      applyTheme(themeSettings);
      saveThemeToStorage(themeSettings);
    }
  }, [themeSettings]);
  return null;
}

function AuthenticatedLayout() {
  const { user, isLoading } = useAuth();
  const [location] = useLocation();
  // Users given a Custom App as "app only" are kept to that standalone app.
  const { data: myApps } = useQuery<{ appOnlyUrl: string | null }>({
    queryKey: ["/api/my-apps"],
    enabled: !!user && !!(user as any)?._isPlatformUser,
  });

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

  if (myApps?.appOnlyUrl) {
    if (myApps.appOnlyUrl.startsWith("/")) return <Redirect to={myApps.appOnlyUrl} />;
    window.location.replace(myApps.appOnlyUrl);
    return null;
  }

  const isPlatformUser = !!(user as any)?._isPlatformUser;
  const SUPER_ADMIN_ONLY = ["/companies", "/observability", "/ai-models"];
  const PLATFORM_USER_ONLY = [
    "/employees", "/recruitment", "/leave", "/attendance", "/payroll",
    "/notifications", "/account-statement", "/customer-profile", "/sub-companies",
    "/pay-now", "/auto-pay", "/billing/invoices", "/billing/recent-transactions",
    "/billing/usage-details", "/billing/cost-details", "/billing/infra-credits", "/billing/credit-notes",
    "/biometric-capture",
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
      <ThemeLoader />
      <div className="flex h-screen w-full">
        <AppSidebar />
        <div className="flex flex-col flex-1 overflow-hidden">
          <header className="flex items-center gap-2 p-2 border-b bg-background sticky top-0 z-50">
            <SidebarTrigger data-testid="button-sidebar-toggle" />
            <div className="flex-1" />
            {isPlatformUser && <PlatformHeaderBar />}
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
              <Route path="/ai-models" component={AiModelsPage} />
              <Route path="/country-payroll" component={CountryPayrollPage} />
              <Route path="/invoicing" component={InvoicingPage} />
              <Route path="/payment-methods" component={PaymentMethodsPage} />
              <Route path="/pricing-calculator" component={PricingCalculatorPage} />
              <Route path="/helpdesk" component={HelpdeskPage} />
              <Route path="/email-service" component={EmailServicePage} />
              <Route path="/ai-agents" component={AiAgentsPage} />
              <Route path="/orchestrator" component={OrchestratorPage} />
              <Route path="/execution-logs" component={ExecutionLogsPage} />
              <Route path="/integrators" component={IntegratorsPage} />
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
              <Route path="/command-centre" component={CommandCentrePage} />
              <Route path="/control-panel" component={ControlPanelPage} />
              <Route path="/payroll-command-centre" component={PayrollCommandCentrePage} />
              <Route path="/templates" component={TemplatesPage} />
              <Route path="/access-control" component={AccessControlPage} />
              <Route path="/biometric-capture" component={BiometricCapturePage} />
              <Route path="/app-builder/studio/:id">
                {(params: { id: string }) => <AppStudioPage id={params.id} />}
              </Route>
              <Route path="/app-builder" component={AppBuilderPage} />
              <Route path="/apps/:id">
                {(params: { id: string }) => <AppDetailPage id={params.id} />}
              </Route>
              <Route path="/portal-theme" component={PortalThemePage} />
              <Route path="/data-repositories" component={DataRepositoriesPage} />
              <Route path="/data-lakes" component={DataLakesPage} />
              <Route path="/data-insights" component={DataInsightsPage} />
              <Route path="/self-healing" component={SelfHealingPage} />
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

// A Custom App's own domain (Access Control → Custom Apps → Standalone app → Custom domain).
// Zyphos's own hosts are never app domains; other hosts are looked up once per browser session.
function isZyphosHost(host: string) {
  return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) || host.endsWith(".onrender.com");
}
function useCustomDomainApp(): "checking" | boolean {
  const host = window.location.hostname;
  const cacheKey = `zyphos-host-app:${host}`;
  const known = isZyphosHost(host) ? "no" : sessionStorage.getItem(cacheKey);
  const [state, setState] = useState<"checking" | boolean>(known === "no" ? false : known === "yes" ? true : "checking");
  useEffect(() => {
    if (state !== "checking") return;
    fetch(`/api/app-standalone/resolve?host=${encodeURIComponent(host)}`, { credentials: "include" })
      .then((r) => { sessionStorage.setItem(cacheKey, r.ok ? "yes" : "no"); setState(r.ok); })
      .catch(() => setState(false));
  }, [state, host, cacheKey]);
  return state;
}

function AppRoutes() {
  const { user, isLoading } = useAuth();
  const [location] = useLocation();
  const customDomain = useCustomDomainApp();

  if (customDomain === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }
  if (customDomain === true) {
    const pageSlug = location.split("?")[0].split("/").filter(Boolean)[0];
    return <StandaloneAppPage host={window.location.hostname} pageSlug={pageSlug} />;
  }

  // A standalone (white-labelled) Custom App: /<company short code>/<app address>[/<page>]
  const standalone = location.match(/^\/([A-Za-z0-9_-]+)\/([a-z0-9][a-z0-9-]{1,39})(?:\/([^/?#]+))?\/?$/);
  if (standalone && !["api", "super-admin", "setup-password"].includes(standalone[1])
      && !RESERVED_PATHS.some(p => p === `/${standalone[1]}` || p.startsWith(`/${standalone[1]}/`))) {
    return <StandaloneAppPage shortCode={standalone[1]} appSlug={standalone[2]} pageSlug={standalone[3]} />;
  }

  if (location === "/") {
    if (isLoading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background">
          <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
        </div>
      );
    }
    if (!user) {
      return <HomePage />;
    }
  }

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

  // App Studio live preview: a page of the app on its own, without the sidebar.
  const previewMatch = location.match(/^\/app-preview\/([^/?]+)/);
  if (previewMatch) {
    if (isLoading) return null;
    if (!user) return <Redirect to="/super-admin" />;
    return <AppPreviewPage id={previewMatch[1]} />;
  }

  if (location.startsWith("/setup-password")) {
    return <SetupPasswordPage />;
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
