import { useState } from "react";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  Headphones, Plus, MessageSquare, Bot, Send, ArrowLeft,
  AlertTriangle, CheckCircle, Clock, XCircle, Zap, TrendingUp,
  BarChart3, Users, Ticket, Star, CircleDot, ArrowUpRight,
  Trash2, Loader2,
} from "lucide-react";

type HelpdeskTicket = {
  id: string;
  ticketNumber: string;
  subject: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  raisedBy: string;
  raisedByEmail: string | null;
  companyId: string | null;
  assignedTo: string | null;
  tags: string[] | null;
  isAiHandled: boolean;
  satisfactionRating: number | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  messages?: HelpdeskMessage[];
};

type HelpdeskMessage = {
  id: string;
  ticketId: string;
  senderType: string;
  senderName: string;
  message: string;
  isAiResponse: boolean;
  createdAt: string;
};

type HelpdeskStats = {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
  closed: number;
  escalated: number;
  aiHandled: number;
  needingAttention: number;
  avgResolutionHours: number;
  categoryBreakdown: Record<string, number>;
  priorityBreakdown: Record<string, number>;
  avgSatisfaction: number | null;
  aiHandledPercentage: number;
};

const CATEGORIES = [
  "general", "technical", "billing", "account", "payroll",
  "leave", "attendance", "recruitment", "onboarding", "compliance",
];

const PRIORITIES = ["low", "medium", "high", "critical"];

function priorityBadge(priority: string) {
  const colors: Record<string, string> = {
    low: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
    medium: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400",
    high: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400",
    critical: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  };
  return <Badge variant="secondary" className={colors[priority] || ""} data-testid={`badge-priority-${priority}`}>{priority}</Badge>;
}

function statusBadge(status: string) {
  const colors: Record<string, string> = {
    open: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
    in_progress: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
    resolved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
    closed: "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-400",
    escalated: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  };
  const labels: Record<string, string> = {
    open: "Open", in_progress: "In Progress", resolved: "Resolved",
    closed: "Closed", escalated: "Escalated",
  };
  return <Badge variant="secondary" className={colors[status] || ""} data-testid={`badge-status-${status}`}>{labels[status] || status}</Badge>;
}

function StatCard({ icon: Icon, label, value, color }: {
  icon: any; label: string; value: string | number; color: string;
}) {
  return (
    <Card>
      <CardContent className="pt-5 pb-4 px-5">
        <div className="flex items-start justify-between gap-1 mb-3">
          <div className={`w-10 h-10 rounded-md flex items-center justify-center ${color}`}>
            <Icon className="w-5 h-5" />
          </div>
        </div>
        <div className="text-2xl font-bold tracking-tight" data-testid={`stat-${label.toLowerCase().replace(/\s+/g, '-')}`}>{value}</div>
        <p className="text-sm text-muted-foreground mt-0.5">{label}</p>
      </CardContent>
    </Card>
  );
}

function TicketDetailView({ ticketId, onBack }: { ticketId: string; onBack: () => void }) {
  const { toast } = useToast();
  const [replyMessage, setReplyMessage] = useState("");

  const { data: ticket, isLoading } = useQuery<HelpdeskTicket>({
    queryKey: ["/api/helpdesk/tickets", ticketId],
    queryFn: async () => {
      const res = await fetch(`/api/helpdesk/tickets/${ticketId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch ticket");
      return res.json();
    },
  });

  const sendReplyMutation = useMutation({
    mutationFn: async (msg: string) => {
      await apiRequest("POST", `/api/helpdesk/tickets/${ticketId}/messages`, {
        message: msg, senderType: "admin", senderName: "Admin",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/tickets", ticketId] });
      setReplyMessage("");
      toast({ title: "Reply sent" });
    },
    onError: () => toast({ title: "Failed to send reply", variant: "destructive" }),
  });

  const aiRespondMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/helpdesk/tickets/${ticketId}/ai-respond`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/tickets", ticketId] });
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/tickets"] });
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/stats"] });
      toast({ title: "AI response generated" });
    },
    onError: () => toast({ title: "AI response failed", variant: "destructive" }),
  });

  const changeStatusMutation = useMutation({
    mutationFn: async (status: string) => {
      await apiRequest("POST", `/api/helpdesk/tickets/${ticketId}/status`, { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/tickets", ticketId] });
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/tickets"] });
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/stats"] });
      toast({ title: "Status updated" });
    },
    onError: () => toast({ title: "Failed to update status", variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-60 w-full" />
      </div>
    );
  }

  if (!ticket) return null;

  return (
    <div className="space-y-4" data-testid="ticket-detail-view">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack} data-testid="button-back-to-list">
          <ArrowLeft className="w-4 h-4 mr-1" /> Back
        </Button>
        <h2 className="text-lg font-semibold" data-testid="text-ticket-number">{ticket.ticketNumber}</h2>
        {statusBadge(ticket.status)}
        {priorityBadge(ticket.priority)}
        {ticket.isAiHandled && <Badge variant="outline" className="gap-1"><Bot className="w-3 h-3" /> AI Handled</Badge>}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base" data-testid="text-ticket-subject">{ticket.subject}</CardTitle>
          <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground mt-1">
            <span>Category: <Badge variant="outline" className="text-xs">{ticket.category}</Badge></span>
            <span>By: {ticket.raisedBy}</span>
            {ticket.raisedByEmail && <span>{ticket.raisedByEmail}</span>}
            <span>Created: {new Date(ticket.createdAt).toLocaleString()}</span>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {["open", "in_progress", "resolved", "closed", "escalated"].map(s => (
              <Button
                key={s}
                size="sm"
                variant={ticket.status === s ? "default" : "outline"}
                onClick={() => changeStatusMutation.mutate(s)}
                disabled={changeStatusMutation.isPending || ticket.status === s}
                data-testid={`button-status-${s}`}
              >
                {s === "open" ? "Open" : s === "in_progress" ? "In Progress" : s === "resolved" ? "Resolved" : s === "closed" ? "Closed" : "Escalated"}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Conversation</CardTitle>
            <Button
              size="sm"
              variant="outline"
              onClick={() => aiRespondMutation.mutate()}
              disabled={aiRespondMutation.isPending || ticket.status === "closed"}
              data-testid="button-ai-respond"
              className="gap-1"
            >
              {aiRespondMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
              AI Respond
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3 max-h-96 overflow-y-auto mb-4" data-testid="ticket-messages">
            {ticket.messages?.map(msg => (
              <div
                key={msg.id}
                className={`p-3 rounded-lg ${
                  msg.senderType === "user"
                    ? "bg-muted ml-0 mr-12"
                    : msg.isAiResponse
                    ? "bg-violet-50 dark:bg-violet-900/20 ml-12 mr-0 border border-violet-200 dark:border-violet-800"
                    : "bg-primary/5 ml-12 mr-0 border"
                }`}
                data-testid={`message-${msg.id}`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs font-semibold">
                    {msg.senderName}
                  </span>
                  {msg.isAiResponse && <Bot className="w-3 h-3 text-violet-600 dark:text-violet-400" />}
                  <span className="text-xs text-muted-foreground ml-auto">
                    {new Date(msg.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm whitespace-pre-wrap">{msg.message}</p>
              </div>
            ))}
            {(!ticket.messages || ticket.messages.length === 0) && (
              <p className="text-sm text-muted-foreground text-center py-4">No messages yet</p>
            )}
          </div>

          {ticket.status !== "closed" && (
            <div className="flex gap-2">
              <Textarea
                placeholder="Type your reply..."
                value={replyMessage}
                onChange={(e) => setReplyMessage(e.target.value)}
                className="flex-1 min-h-[60px]"
                data-testid="input-reply-message"
              />
              <Button
                onClick={() => replyMessage.trim() && sendReplyMutation.mutate(replyMessage.trim())}
                disabled={!replyMessage.trim() || sendReplyMutation.isPending}
                data-testid="button-send-reply"
              >
                <Send className="w-4 h-4" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function HelpdeskPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("dashboard");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [pendingDeleteTicketId, setPendingDeleteTicketId] = useState<string | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [newTicket, setNewTicket] = useState({
    subject: "", description: "", category: "general", priority: "medium",
    raisedBy: "", raisedByEmail: "",
  });

  const { data: stats, isLoading: statsLoading } = useQuery<HelpdeskStats>({
    queryKey: ["/api/helpdesk/stats"],
  });

  const { data: tickets, isLoading: ticketsLoading } = useQuery<HelpdeskTicket[]>({
    queryKey: ["/api/helpdesk/tickets"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const createTicketMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/helpdesk/tickets", newTicket);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/tickets"] });
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/stats"] });
      setCreateDialogOpen(false);
      setNewTicket({ subject: "", description: "", category: "general", priority: "medium", raisedBy: "", raisedByEmail: "" });
      toast({ title: "Ticket created" });
    },
    onError: () => toast({ title: "Failed to create ticket", variant: "destructive" }),
  });

  const deleteTicketMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/helpdesk/tickets/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/tickets"] });
      queryClient.invalidateQueries({ queryKey: ["/api/helpdesk/stats"] });
      toast({ title: "Ticket deleted" });
    },
    onError: () => toast({ title: "Failed to delete ticket", variant: "destructive" }),
  });

  const filteredTickets = (tickets || []).filter(t => {
    if (filterStatus !== "all" && t.status !== filterStatus) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return t.subject.toLowerCase().includes(q) || t.ticketNumber.toLowerCase().includes(q) || t.raisedBy.toLowerCase().includes(q);
    }
    return true;
  });

  if (selectedTicketId) {
    return (
      <div className="p-6">
        <TicketDetailView ticketId={selectedTicketId} onBack={() => setSelectedTicketId(null)} />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="helpdesk-page">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="text-helpdesk-title">Helpdesk</h1>
          <p className="text-muted-foreground text-sm mt-1">Manage support tickets with AI-powered responses</p>
        </div>
        <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
          <DialogTrigger asChild>
            <Button data-testid="button-create-ticket" className="gap-1">
              <Plus className="w-4 h-4" /> New Ticket
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Create Support Ticket</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div>
                <Label>Subject</Label>
                <Input
                  value={newTicket.subject}
                  onChange={(e) => setNewTicket(p => ({ ...p, subject: e.target.value }))}
                  placeholder="Brief description of the issue"
                  data-testid="input-ticket-subject"
                />
              </div>
              <div>
                <Label>Description</Label>
                <Textarea
                  value={newTicket.description}
                  onChange={(e) => setNewTicket(p => ({ ...p, description: e.target.value }))}
                  placeholder="Detailed explanation of the problem..."
                  className="min-h-[100px]"
                  data-testid="input-ticket-description"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Category</Label>
                  <Select value={newTicket.category} onValueChange={v => setNewTicket(p => ({ ...p, category: v }))}>
                    <SelectTrigger data-testid="select-ticket-category"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CATEGORIES.map(c => <SelectItem key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Priority</Label>
                  <Select value={newTicket.priority} onValueChange={v => setNewTicket(p => ({ ...p, priority: v }))}>
                    <SelectTrigger data-testid="select-ticket-priority"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PRIORITIES.map(p => <SelectItem key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Raised By</Label>
                  <Input
                    value={newTicket.raisedBy}
                    onChange={(e) => setNewTicket(p => ({ ...p, raisedBy: e.target.value }))}
                    placeholder="Name"
                    data-testid="input-ticket-raised-by"
                  />
                </div>
                <div>
                  <Label>Email</Label>
                  <Input
                    value={newTicket.raisedByEmail}
                    onChange={(e) => setNewTicket(p => ({ ...p, raisedByEmail: e.target.value }))}
                    placeholder="Email address"
                    data-testid="input-ticket-email"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                onClick={() => createTicketMutation.mutate()}
                disabled={!newTicket.subject || !newTicket.description || !newTicket.raisedBy || createTicketMutation.isPending}
                data-testid="button-submit-ticket"
              >
                {createTicketMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
                Create Ticket
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList data-testid="helpdesk-tabs">
          <TabsTrigger value="dashboard" data-testid="tab-dashboard">Dashboard</TabsTrigger>
          <TabsTrigger value="tickets" data-testid="tab-tickets">All Tickets</TabsTrigger>
        </TabsList>

        <TabsContent value="dashboard" forceMount className="data-[state=inactive]:hidden mt-4 space-y-6">
          {statsLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Card key={i}><CardContent className="pt-5 pb-4"><Skeleton className="h-20 w-full" /></CardContent></Card>
              ))}
            </div>
          ) : stats ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="helpdesk-stats-grid">
                <StatCard icon={Ticket} label="Total Tickets" value={stats.total} color="bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" />
                <StatCard icon={CircleDot} label="Open" value={stats.open} color="bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400" />
                <StatCard icon={Clock} label="In Progress" value={stats.inProgress} color="bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" />
                <StatCard icon={CheckCircle} label="Resolved" value={stats.resolved} color="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" />
                <StatCard icon={XCircle} label="Closed" value={stats.closed} color="bg-gray-100 text-gray-700 dark:bg-gray-900/30 dark:text-gray-400" />
                <StatCard icon={AlertTriangle} label="Needing Attention" value={stats.needingAttention} color="bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" />
                <StatCard icon={Bot} label="AI Handled" value={`${stats.aiHandledPercentage}%`} color="bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400" />
                <StatCard icon={TrendingUp} label="Avg Resolution (hrs)" value={stats.avgResolutionHours} color="bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card data-testid="category-breakdown-card">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <BarChart3 className="w-4 h-4" /> Category Breakdown
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {Object.entries(stats.categoryBreakdown).sort(([, a], [, b]) => b - a).map(([cat, count]) => {
                        const maxCount = Math.max(...Object.values(stats.categoryBreakdown), 1);
                        return (
                          <div key={cat} className="space-y-1" data-testid={`category-bar-${cat}`}>
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <span className="font-medium capitalize">{cat}</span>
                              <span className="text-muted-foreground">{count}</span>
                            </div>
                            <div className="h-2 rounded-full bg-muted overflow-hidden">
                              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(count / maxCount) * 100}%` }} />
                            </div>
                          </div>
                        );
                      })}
                      {Object.keys(stats.categoryBreakdown).length === 0 && (
                        <p className="text-sm text-muted-foreground text-center py-4">No ticket data yet</p>
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card data-testid="priority-breakdown-card">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <Zap className="w-4 h-4" /> Priority Distribution
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {PRIORITIES.map(p => {
                        const count = stats.priorityBreakdown[p] || 0;
                        const colors: Record<string, string> = {
                          low: "bg-blue-500", medium: "bg-yellow-500", high: "bg-orange-500", critical: "bg-red-500",
                        };
                        return (
                          <div key={p} className="space-y-1" data-testid={`priority-bar-${p}`}>
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <span className="font-medium capitalize">{p}</span>
                              <span className="text-muted-foreground">{count}</span>
                            </div>
                            <div className="h-2 rounded-full bg-muted overflow-hidden">
                              <div className={`h-full rounded-full transition-all ${colors[p]}`} style={{ width: `${stats.total > 0 ? (count / stats.total) * 100 : 0}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {stats.avgSatisfaction !== null && (
                <Card data-testid="satisfaction-card">
                  <CardContent className="pt-5 pb-4 px-5">
                    <div className="flex items-center gap-3">
                      <Star className="w-6 h-6 text-amber-500" />
                      <div>
                        <p className="text-lg font-bold" data-testid="stat-avg-satisfaction">{stats.avgSatisfaction} / 5</p>
                        <p className="text-sm text-muted-foreground">Average Satisfaction Rating</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          ) : null}
        </TabsContent>

        <TabsContent value="tickets" forceMount className="data-[state=inactive]:hidden mt-4 space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <Input
              placeholder="Search tickets..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-64"
              data-testid="input-search-tickets"
            />
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-40" data-testid="select-filter-status"><SelectValue placeholder="Filter Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="open">Open</SelectItem>
                <SelectItem value="in_progress">In Progress</SelectItem>
                <SelectItem value="resolved">Resolved</SelectItem>
                <SelectItem value="closed">Closed</SelectItem>
                <SelectItem value="escalated">Escalated</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {ticketsLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
            </div>
          ) : filteredTickets.length === 0 ? (
            <div className="text-center py-12">
              <Headphones className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
              <p className="text-sm text-muted-foreground" data-testid="text-no-tickets">No tickets found</p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredTickets.map(ticket => (
                <Card
                  key={ticket.id}
                  className="cursor-pointer hover:bg-muted/50 transition-colors"
                  onClick={() => setSelectedTicketId(ticket.id)}
                  data-testid={`ticket-card-${ticket.id}`}
                >
                  <CardContent className="py-3 px-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="text-xs font-mono text-muted-foreground" data-testid={`ticket-number-${ticket.id}`}>{ticket.ticketNumber}</span>
                          {statusBadge(ticket.status)}
                          {priorityBadge(ticket.priority)}
                          <Badge variant="outline" className="text-xs">{ticket.category}</Badge>
                          {ticket.isAiHandled && <Badge variant="outline" className="text-xs gap-1"><Bot className="w-3 h-3" /> AI</Badge>}
                        </div>
                        <p className="text-sm font-medium truncate" data-testid={`ticket-subject-${ticket.id}`}>{ticket.subject}</p>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
                          <span>{ticket.raisedBy}</span>
                          <span>{new Date(ticket.createdAt).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          onClick={(e) => { e.stopPropagation(); setSelectedTicketId(ticket.id); }}
                          data-testid={`button-view-${ticket.id}`}
                        >
                          <ArrowUpRight className="w-4 h-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive"
                          onClick={(e) => { e.stopPropagation(); setPendingDeleteTicketId(ticket.id); }}
                          data-testid={`button-delete-${ticket.id}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ConfirmDeleteDialog
        open={!!pendingDeleteTicketId}
        onOpenChange={(open) => { if (!open) setPendingDeleteTicketId(null); }}
        title="Delete ticket?"
        description="This will permanently remove this helpdesk ticket and all its messages. This action cannot be undone."
        onConfirm={() => { if (pendingDeleteTicketId) { deleteTicketMutation.mutate(pendingDeleteTicketId); setPendingDeleteTicketId(null); } }}
        loading={deleteTicketMutation.isPending}
      />
    </div>
  );
}
