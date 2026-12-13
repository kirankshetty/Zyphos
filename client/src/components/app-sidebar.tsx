import { useState } from "react";
import { useLocation, Link } from "wouter";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarHeader,
  SidebarFooter,
} from "@/components/ui/sidebar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  LayoutDashboard, Users, CalendarDays, Clock, Briefcase,
  DollarSign, Shield, LogOut, Cpu, Settings, Building2, ShieldCheck, UserCog,
  Megaphone, Activity, Globe, FileText, CreditCard, Headphones, Mail,
  Bot, GitBranch, ScrollText, Bell, Receipt, UserCircle, Building, LayoutGrid,
  Wallet, RefreshCw, BarChart3, Gift, ArrowUpDown, ChevronRight, Radar, KeyRound, Fingerprint, Sparkles, Plug, Calculator,
  Hammer, AppWindow, Package, ShoppingCart, Truck, HeartPulse, BookOpen, Layers, Palette,
  Database, LineChart, Stethoscope,
  ExternalLink,
} from "lucide-react";
import type { CustomApp, Company } from "@shared/schema";
import { useAuth } from "@/lib/auth";
import { useQuery, useMutation } from "@tanstack/react-query";
import type { CustomPage, PageSection } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const mainNav = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "Employees", url: "/employees", icon: Users },
  { title: "Recruitment", url: "/recruitment", icon: Briefcase },
  { title: "Leave", url: "/leave", icon: CalendarDays },
  { title: "Attendance", url: "/attendance", icon: Clock },
  { title: "Biometric Feed", url: "/biometric-capture", icon: Fingerprint },
  { title: "Payroll", url: "/payroll", icon: DollarSign },
];

const commandCentreNav = [
  { title: "Control Panel", url: "/control-panel", icon: LayoutDashboard },
  { title: "Payroll Command Centre", url: "/payroll-command-centre", icon: Sparkles },
  { title: "Self-Healing", url: "/self-healing", icon: Stethoscope },
];

const adminNav = [
  { title: "Companies", url: "/companies", icon: Building2 },
  { title: "Sub-Companies", url: "/sub-companies", icon: Building },
  { title: "Platform Users", url: "/platform-users", icon: UserCog },
  { title: "Roles", url: "/roles", icon: ShieldCheck },
  { title: "Access Control", url: "/access-control", icon: KeyRound },
];

const notificationsNav = [
  { title: "Announcements", url: "/announcements", icon: Megaphone },
  { title: "Notifications", url: "/notifications", icon: Bell },
];

const billingNav = [
  { title: "Invoicing", url: "/invoicing", icon: FileText },
  { title: "Payment Methods", url: "/payment-methods", icon: CreditCard },
  { title: "Pricing Calculator", url: "/pricing-calculator", icon: Calculator },
  { title: "Account Statement", url: "/account-statement", icon: Receipt },
];

const platformBillingNav = [
  { title: "Pay Now", url: "/pay-now", icon: Wallet },
  { title: "Auto Pay", url: "/auto-pay", icon: RefreshCw },
];

const accountStatementSubNav = [
  { title: "Invoices", url: "/billing/invoices", icon: FileText },
  { title: "Recent Transactions", url: "/billing/recent-transactions", icon: ArrowUpDown },
  { title: "Usage Details", url: "/billing/usage-details", icon: BarChart3 },
  { title: "Pricing Calculator", url: "/pricing-calculator", icon: Calculator },
  { title: "Cost Details", url: "/billing/cost-details", icon: Wallet },
  { title: "Credit Details", url: "/billing/infra-credits", icon: Gift },
  { title: "Credit Notes", url: "/billing/credit-notes", icon: FileText },
  { title: "Company Profile", url: "/customer-profile", icon: UserCircle },
];

const supportNav = [
  { title: "Helpdesk", url: "/helpdesk", icon: Headphones },
  { title: "Email Service", url: "/email-service", icon: Mail },
];

const operationsNav = [
  { title: "Observability", url: "/observability", icon: Activity },
  { title: "Self-Healing", url: "/self-healing", icon: Stethoscope },
  { title: "AI Models", url: "/ai-models", icon: Cpu },
];

const configurationNav = [
  { title: "Multi Country Payroll", url: "/country-payroll", icon: Globe },
  { title: "AI Agents", url: "/ai-agents", icon: Bot },
  { title: "Orchestrator", url: "/orchestrator", icon: GitBranch },
  { title: "Command Centre", url: "/command-centre", icon: Radar },
  { title: "Templates", url: "/templates", icon: FileText },
  { title: "Pages", url: "/custom-pages", icon: FileText },
  { title: "Sections", url: "/page-sections", icon: LayoutGrid },
  { title: "Integrators", url: "/integrators", icon: Plug },
  { title: "Execution Logs", url: "/execution-logs", icon: ScrollText },
  { title: "App Builder", url: "/app-builder", icon: Hammer },
];

const settingsNav = [
  { title: "Customer Profile", url: "/customer-profile", icon: UserCircle },
  { title: "Portal Theme", url: "/portal-theme", icon: Palette },
  { title: "Data Handling", url: "/data-handling", icon: Shield },
];

const SUPER_ADMIN_ONLY_URLS = ["/companies", "/observability", "/ai-models"];
const PLATFORM_USER_ONLY_URLS = [
  "/", "/employees", "/recruitment", "/leave", "/attendance", "/payroll",
  "/biometric-capture",
  "/templates", // document templates are per company; super-admins have none
  "/notifications", "/account-statement", "/customer-profile", "/sub-companies",
  "/command-centre", "/control-panel", "/payroll-command-centre", "/pay-now", "/auto-pay", "/billing/invoices", "/billing/recent-transactions",
  "/billing/usage-details", "/billing/cost-details", "/billing/infra-credits", "/billing/credit-notes",
];

const URL_TO_PERMISSION_MODULE: Record<string, string> = {
  "/employees": "employees",
  "/recruitment": "recruitment",
  "/leave": "leave",
  "/attendance": "attendance",
  "/payroll": "payroll",
  "/companies": "companies",
  "/sub-companies": "sub-companies",
  "/platform-users": "users",
  "/roles": "roles",
  "/announcements": "announcements",
  "/notifications": "notifications",
  "/country-payroll": "country-payroll",
  "/invoicing": "invoicing",
  "/payment-methods": "payment-methods",
  "/account-statement": "account-statement",
  "/helpdesk": "helpdesk",
  "/email-service": "email-service",
  "/observability": "observability",
  "/ai-agents": "ai-agents",
  "/orchestrator": "orchestrator",
  "/custom-pages": "pages",
  "/page-sections": "sections",
  "/execution-logs": "execution-logs",
  "/integrators": "integrators",
  "/access-control": "access-control",
  "/control-panel": "payroll",
  "/payroll-command-centre": "payroll",
  "/self-healing": "self-healing",
};

export function AppSidebar() {
  const [location] = useLocation();
  const { user, logout } = useAuth();
  const isPlatformUser = !!(user as any)?._isPlatformUser;
  const isAdmin = !!(user as any)?._isAdmin;
  const userPermissions: string[] = (user as any)?.permissions || [];
  const { toast } = useToast();

  const [showChangePwd, setShowChangePwd] = useState(false);
  const [pwdForm, setPwdForm] = useState({ current: "", next: "", confirm: "" });
  const [pwdError, setPwdError] = useState("");

  const changePwdMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/change-password", {
        currentPassword: pwdForm.current,
        newPassword: pwdForm.next,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Password changed", description: "Your password has been updated successfully." });
      setShowChangePwd(false);
      setPwdForm({ current: "", next: "", confirm: "" });
      setPwdError("");
    },
    onError: (err: any) => {
      const raw: string = err?.message ?? "Failed to change password";
      const match = raw.match(/^\d+: (.+)$/s);
      if (match) {
        try { setPwdError(JSON.parse(match[1]).message ?? raw); return; } catch {}
        setPwdError(match[1]);
      } else {
        setPwdError(raw);
      }
    },
  });

  function handleChangePwd() {
    setPwdError("");
    if (!pwdForm.current) { setPwdError("Please enter your current password"); return; }
    if (pwdForm.next.length < 6) { setPwdError("New password must be at least 6 characters"); return; }
    if (pwdForm.next !== pwdForm.confirm) { setPwdError("New passwords do not match"); return; }
    changePwdMutation.mutate();
  }

  const { data: companyProfile } = useQuery<Company>({
    queryKey: ["/api/customer-profile"],
    enabled: isPlatformUser,
  });

  const { data: publishedPages = [] } = useQuery<CustomPage[]>({
    queryKey: ["/api/my-pages"],
  });

  const { data: pageSectionsData = [] } = useQuery<PageSection[]>({
    queryKey: ["/api/my-sections"],
  });

  const { data: customAppsData = [] } = useQuery<CustomApp[]>({
    queryKey: ["/api/custom-apps"],
    enabled: !isPlatformUser,
  });
  // Company users: the Custom Apps given to them (Access Control → Custom Apps), all apps for company admins.
  const { data: myApps } = useQuery<{
    apps: { id: string; name: string; embedded: boolean; pages: { id: string; name: string; slug: string }[]; standaloneUrl: string | null }[];
    appPageIds: string[];
  }>({
    queryKey: ["/api/my-apps"],
    enabled: isPlatformUser,
  });
  const appPageIdSet = new Set(myApps?.appPageIds ?? []);

  // Build set of native-page URLs the current user is allowed to access.
  // Works for any page that has a nativeUrl in content (regardless of sourceType).
  // For platform users, ALSO enforce section-level access: if the page belongs to a section
  // that is not in pageSectionsData (i.e. the user lacks section access), hide that URL.
  const accessibleSectionIds = new Set(pageSectionsData.map(s => s.id));
  const allowedNativeUrls = new Set<string>(
    publishedPages
      .filter(p => {
        const nativeUrl = (p.content as any)?.nativeUrl;
        if (!nativeUrl) return false;
        // Non-admin platform users must also have section-level access to the page's section
        if (isPlatformUser && !isAdmin && (p as any).sectionId) {
          return accessibleSectionIds.has((p as any).sectionId);
        }
        return true;
      })
      .map(p => (p.content as any)?.nativeUrl)
      .filter(Boolean)
  );

  const hasModuleAccess = (url: string): boolean => {
    if (!isPlatformUser) return true;
    const mod = URL_TO_PERMISSION_MODULE[url];
    if (!mod) return true;
    return userPermissions.some(p => p.startsWith(`${mod}:`));
  };

  // For native pages in commandCentreNav / configurationNav, platform users are
  // additionally filtered by resource-access-mappings (via allowedNativeUrls).
  const hasNativeAccess = (url: string): boolean => {
    if (!isPlatformUser) return true;           // admins always see all
    if (!allowedNativeUrls.has(url)) return false; // access control denied
    return true;
  };

  const filterNav = (items: typeof mainNav) => {
    const filtered = isPlatformUser
      ? items.filter(i => !SUPER_ADMIN_ONLY_URLS.includes(i.url))
      : items.filter(i => !PLATFORM_USER_ONLY_URLS.includes(i.url));
    return filtered.filter(i => hasModuleAccess(i.url));
  };

  // For sections whose items are native pages (Control Room), apply native-access check
  const filterNativeNav = (items: typeof commandCentreNav) => {
    const filtered = isPlatformUser
      ? items.filter(i => !SUPER_ADMIN_ONLY_URLS.includes(i.url))
      : items.filter(i => !PLATFORM_USER_ONLY_URLS.includes(i.url));
    return filtered.filter(i => hasModuleAccess(i.url) && hasNativeAccess(i.url));
  };

  return (
    <Sidebar>
      <SidebarHeader className="p-4">
        <div className="flex items-center gap-3">
          {isPlatformUser && companyProfile?.companyLogoUrl ? (
            <img
              src={companyProfile.companyLogoUrl}
              alt={companyProfile.orgName || "Company Logo"}
              className="w-9 h-9 rounded-md object-contain border flex-shrink-0"
              data-testid="img-sidebar-company-logo"
            />
          ) : (
            <div className="w-9 h-9 rounded-md bg-primary flex items-center justify-center flex-shrink-0">
              <Shield className="w-5 h-5 text-primary-foreground" />
            </div>
          )}
          <div className="min-w-0">
            <p className="font-bold text-sm tracking-tight truncate" data-testid="text-sidebar-brand">
              {isPlatformUser && companyProfile?.orgName ? companyProfile.orgName : "Zyphos"}
            </p>
            <p className="text-xs text-muted-foreground truncate">
              {isPlatformUser ? "Powered by Zyphos" : "AI-Powered Business Apps"}
            </p>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {(!isPlatformUser || isAdmin) && filterNav(mainNav).length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Main</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {filterNav(mainNav).map((item) => {
                const isActive = item.url === "/" ? location === "/" : location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase()}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {filterNativeNav(commandCentreNav).length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Control Room</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {filterNativeNav(commandCentreNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {(!isPlatformUser || isAdmin) && filterNav(adminNav).length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Administration</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {filterNav(adminNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {(!isPlatformUser || isAdmin) && filterNav(configurationNav).length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Configuration</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {filterNav(configurationNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
              {/* Data Analytics sub-section */}
              <Collapsible
                defaultOpen={location.startsWith("/data-repositories") || location.startsWith("/data-insights") || location.startsWith("/data-lakes")}
                className="group/collapsible"
              >
                <SidebarMenuItem>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton
                      isActive={location.startsWith("/data-repositories") || location.startsWith("/data-insights") || location.startsWith("/data-lakes")}
                      data-testid="nav-data-analytics"
                    >
                      <Database className="w-4 h-4" />
                      <span>Data Analytics</span>
                      <ChevronRight className="ml-auto w-4 h-4 transition-transform group-data-[state=open]/collapsible:rotate-90" />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub>
                      <SidebarMenuSubItem>
                        <SidebarMenuSubButton asChild isActive={location.startsWith("/data-repositories")} data-testid="nav-data-repositories">
                          <Link href="/data-repositories">
                            <Database className="w-3 h-3" />
                            <span>Data Repositories</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                      <SidebarMenuSubItem>
                        <SidebarMenuSubButton asChild isActive={location.startsWith("/data-lakes")} data-testid="nav-data-lakes">
                          <Link href="/data-lakes">
                            <Layers className="w-3 h-3" />
                            <span>Data Lakes</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                      <SidebarMenuSubItem>
                        <SidebarMenuSubButton asChild isActive={location.startsWith("/data-insights")} data-testid="nav-data-insights">
                          <Link href="/data-insights">
                            <LineChart className="w-3 h-3" />
                            <span>Data Insights</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {(!isPlatformUser || isAdmin) && (
        <SidebarGroup>
          <SidebarGroupLabel>Billing</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {isPlatformUser && isAdmin && filterNav(platformBillingNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
              {isPlatformUser && isAdmin && (
                <Collapsible
                  defaultOpen={location.startsWith("/billing/") || location === "/account-statement" || location === "/pricing-calculator"}
                  className="group/collapsible"
                >
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton
                        isActive={location.startsWith("/billing/") || location === "/account-statement" || location === "/pricing-calculator"}
                        data-testid="nav-account-statement"
                      >
                        <Receipt className="w-4 h-4" />
                        <span>Account Statement</span>
                        <ChevronRight className="ml-auto w-4 h-4 transition-transform group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {accountStatementSubNav.map((sub) => {
                          const isSubActive = location === sub.url;
                          return (
                            <SidebarMenuSubItem key={sub.title}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={isSubActive}
                                data-testid={`nav-${sub.title.toLowerCase().replace(/\s+/g, '-')}`}
                              >
                                <Link href={sub.url}>
                                  <sub.icon className="w-3.5 h-3.5" />
                                  <span>{sub.title}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          );
                        })}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              )}
              {!isPlatformUser && filterNav(billingNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {(!isPlatformUser || isAdmin) && filterNav(notificationsNav).length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Notifications</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {filterNav(notificationsNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {(!isPlatformUser || isAdmin) && filterNav(supportNav).length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Support</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {filterNav(supportNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {(!isPlatformUser || isAdmin) && filterNav(operationsNav).length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Operations</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {filterNav(operationsNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {(!isPlatformUser || isAdmin) && filterNav(settingsNav).length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Compliance</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {filterNav(settingsNav).map((item) => {
                const isActive = location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}
        {isPlatformUser && (() => {
          // Exclude pages with a nativeUrl — they're rendered via commandCentreNav (Control Room section)
          // This covers both legacy sourceType="native" and pages converted to prompt with nativeUrl.
          // Custom App pages are listed under their app (below), not here.
          const customOnlyPages = publishedPages.filter(p => !((p.content as any)?.nativeUrl) && !appPageIdSet.has(p.id));
          const activeSections = pageSectionsData.filter(s => s.status === "active");
          const sectionedPages = customOnlyPages.filter(p => p.sectionId && activeSections.some(s => s.id === p.sectionId));
          const unsectionedPages = customOnlyPages.filter(p => !p.sectionId || !activeSections.some(s => s.id === p.sectionId));

          return (
            <>
              {activeSections.map(section => {
                const sectionPages = sectionedPages.filter(p => p.sectionId === section.id);
                if (sectionPages.length === 0) return null;
                return (
                  <SidebarGroup key={section.id}>
                    <SidebarGroupLabel>{section.name}</SidebarGroupLabel>
                    <SidebarGroupContent>
                      <SidebarMenu>
                        {sectionPages.map(page => {
                          const pageUrl = `/pages/${page.slug}`;
                          const isActive = location === pageUrl;
                          return (
                            <SidebarMenuItem key={page.id}>
                              <SidebarMenuButton asChild isActive={isActive} data-testid={`nav-page-${page.slug}`}>
                                <Link href={pageUrl}>
                                  <FileText className="w-4 h-4" />
                                  <span>{page.name}</span>
                                </Link>
                              </SidebarMenuButton>
                            </SidebarMenuItem>
                          );
                        })}
                      </SidebarMenu>
                    </SidebarGroupContent>
                  </SidebarGroup>
                );
              })}
              {unsectionedPages.length > 0 && (
              <SidebarGroup>
                <SidebarGroupLabel>Custom Pages</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {unsectionedPages.map(page => {
                      const pageUrl = `/pages/${page.slug}`;
                      const isActive = location === pageUrl;
                      return (
                        <SidebarMenuItem key={page.id}>
                          <SidebarMenuButton asChild isActive={isActive} data-testid={`nav-page-${page.slug}`}>
                            <Link href={pageUrl}>
                              <FileText className="w-4 h-4" />
                              <span>{page.name}</span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
              )}
            </>
          );
        })()}
        {/* ── Custom Apps: super-admins see every app; company users see the apps given to them ── */}
        {(() => {
          const visibleApps = isPlatformUser
            ? (myApps?.apps ?? [])
            : customAppsData.map(a => ({
                id: a.id, name: a.name, embedded: true, standaloneUrl: null as string | null,
                pages: publishedPages.filter(p => (a.pageIds ?? []).includes(p.id)),
              }));

          if (visibleApps.length === 0) return null;

          return (
            <SidebarGroup>
              <SidebarGroupLabel className="flex items-center gap-1.5">
                <Layers className="h-3 w-3" />
                Custom Apps
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visibleApps.map(app => {
                    const appPages = app.pages;
                    const isAppActive = appPages.some(p => location === `/pages/${p.slug}`);
                    return (
                      <SidebarMenuItem key={app.id}>
                        <SidebarMenuButton
                          isActive={isAppActive}
                          data-testid={`nav-custom-app-${app.id}`}
                          className="cursor-default"
                        >
                          <AppWindow className="w-4 h-4" />
                          <span className="font-medium">{app.name}</span>
                        </SidebarMenuButton>
                        {(appPages.length > 0 || app.standaloneUrl) && (
                          <SidebarMenuSub>
                            {appPages.map(pg => {
                              const pageUrl = `/pages/${pg.slug}`;
                              const isActive = location === pageUrl;
                              return (
                                <SidebarMenuSubItem key={pg.id}>
                                  <SidebarMenuSubButton asChild isActive={isActive} data-testid={`nav-app-page-${pg.slug}`}>
                                    <Link href={pageUrl}>
                                      <FileText className="w-3.5 h-3.5" />
                                      <span>{pg.name}</span>
                                    </Link>
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                              );
                            })}
                            {app.standaloneUrl && (
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton asChild data-testid={`nav-app-standalone-${app.id}`}>
                                  <a href={app.standaloneUrl} target="_blank" rel="noreferrer">
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Open as standalone app</span>
                                  </a>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            )}
                          </SidebarMenuSub>
                        )}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })()}
      </SidebarContent>
      <SidebarFooter className="p-3">
        <div className="flex items-center gap-3 p-2 rounded-md">
          <Avatar className="w-8 h-8">
            <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
              {user ? `${user.firstName[0]}${user.lastName[0]}` : "SA"}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{user?.firstName} {user?.lastName}</p>
            <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
          </div>
          <Button
            size="icon"
            variant="ghost"
            title="Change password"
            onClick={() => { setPwdForm({ current: "", next: "", confirm: "" }); setPwdError(""); setShowChangePwd(true); }}
            data-testid="button-change-password"
          >
            <KeyRound className="w-4 h-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={logout}
            data-testid="button-logout"
          >
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
        {isPlatformUser && (
          <p className="text-center text-[10px] text-muted-foreground/60 pb-1" data-testid="text-powered-by-zyphos">
            Powered by Zyphos
          </p>
        )}
      </SidebarFooter>

      <Dialog open={showChangePwd} onOpenChange={setShowChangePwd}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-change-password">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              Change Password
            </DialogTitle>
            <DialogDescription>
              Enter your current password, then choose a new one.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="pwd-current">Current password</Label>
              <Input
                id="pwd-current"
                type="password"
                placeholder="••••••••"
                value={pwdForm.current}
                onChange={e => setPwdForm(f => ({ ...f, current: e.target.value }))}
                data-testid="input-current-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pwd-new">New password</Label>
              <Input
                id="pwd-new"
                type="password"
                placeholder="••••••••"
                value={pwdForm.next}
                onChange={e => setPwdForm(f => ({ ...f, next: e.target.value }))}
                data-testid="input-new-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pwd-confirm">Confirm new password</Label>
              <Input
                id="pwd-confirm"
                type="password"
                placeholder="••••••••"
                value={pwdForm.confirm}
                onChange={e => setPwdForm(f => ({ ...f, confirm: e.target.value }))}
                onKeyDown={e => { if (e.key === "Enter") handleChangePwd(); }}
                data-testid="input-confirm-password"
              />
            </div>
            {pwdError && (
              <p className="text-sm text-destructive" data-testid="text-password-error">{pwdError}</p>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowChangePwd(false)} data-testid="button-cancel-password">
              Cancel
            </Button>
            <Button onClick={handleChangePwd} disabled={changePwdMutation.isPending} data-testid="button-submit-password">
              {changePwdMutation.isPending ? "Saving…" : "Change Password"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Sidebar>
  );
}
