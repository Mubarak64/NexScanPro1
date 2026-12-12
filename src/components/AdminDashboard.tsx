import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Calendar,
  Copy,
  CreditCard,
  Database,
  Download,
  FolderKanban,
  HelpCircle,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Tag,
  Upload,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import {
  adminCreatePostgresBackup,
  adminDownloadPostgresBackup,
  adminDownloadProjectZip,
  adminFetchPostgresStats,
  adminRestorePostgresBackup,
  adminSyncAllToPostgres,
  dispatchNotification,
  getAdminSecurityStatus,
  getIntegrationStatus,
  sendEmailNotification,
  sendWhatsAppMessage,
  setupAdminPin,
  verifyAdminPin,
} from '../lib/api';
import { formatDateTime, formatInr, makeId } from '../lib/firebase';
import {
  adminActivateOrExtendMembership,
  adminAdjustCredits,
  adminDeleteService,
  adminFetchAdmins,
  adminFetchAuditLogs,
  adminFetchCoupons,
  adminFetchFilesForContext,
  adminFetchFullExportSnapshot,
  adminFetchMemberships,
  adminFetchMessages,
  adminFetchOrders,
  adminFetchProjects,
  adminFetchRefunds,
  adminFetchSocialRequests,
  adminFetchStaff,
  adminFetchTickets,
  adminFetchTransactions,
  adminFetchUsers,
  adminFetchWallets,
  adminProcessRefund,
  adminSaveCategory,
  adminSaveCoupon,
  adminSavePlan,
  adminSaveService,
  adminSaveStaff,
  adminUpdateOrder,
  adminUpdateProject,
  adminUpdateSocialRequest,
  adminUpdateTicket,
  adminUpdateUserStatus,
  adminVerifyManualTransaction,
  createNotification,
  initializeDefaultCatalog,
  logAudit,
  saveSiteSettings,
  sendThreadMessage,
} from '../lib/store';
import {
  STAFF_ROLE_PERMISSIONS,
  type AdminMember,
  type AuditLog,
  type Coupon,
  type CreditWallet,
  type FileAsset,
  type IntegrationStatus,
  type Membership,
  type MembershipPlan,
  type Message,
  type OrderStatus,
  type PostgresStats,
  type ProjectMilestone,
  type ProjectStatus,
  type RefundRequest,
  type ServiceCategory,
  type ServiceItem,
  type ServiceOrder,
  type SiteSettings,
  type SocialRequest,
  type StaffMember,
  type StaffRole,
  type SupportTicket,
  type TicketStatus,
  type Transaction,
  type UserProfile,
  type WebAppProject,
} from '../types/domain';

function toJsDate(val: unknown): Date {
  if (!val) return new Date();
  if (val instanceof Date) return val;
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }
  if (typeof val === 'object' && val !== null) {
    const rec = val as { toDate?: () => Date; seconds?: number };
    if (typeof rec.toDate === 'function') return rec.toDate();
    if (typeof rec.seconds === 'number') return new Date(rec.seconds * 1000);
  }
  return new Date();
}

function isSafeHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

type AdminModule =
  | 'overview'
  | 'customers'
  | 'memberships'
  | 'plans'
  | 'services'
  | 'categories'
  | 'orders'
  | 'projects'
  | 'social'
  | 'payments'
  | 'refunds'
  | 'credits'
  | 'whatsapp'
  | 'support'
  | 'coupons'
  | 'notifications'
  | 'team'
  | 'reports'
  | 'settings'
  | 'backups'
  | 'security'
  | 'audit_logs';

export function AdminDashboard({
  settings,
  plans,
  categories,
  services,
  theme,
  toggleTheme,
  onReloadCatalog,
  onGoCustomer,
  onGoPublic,
}: {
  settings: SiteSettings;
  plans: MembershipPlan[];
  categories: ServiceCategory[];
  services: ServiceItem[];
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  onReloadCatalog: () => Promise<void>;
  onGoCustomer: () => void;
  onGoPublic: () => void;
}) {
  const { firebaseUser, isAdmin, roleLabel, permissions, logout } = useAuth();
  const actorUid = firebaseUser?.uid || '';
  const actorEmail = firebaseUser?.email || '';

  const [mod, setMod] = useState<AdminModule>('overview');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Admin datasets
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [projects, setProjects] = useState<WebAppProject[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [refunds, setRefunds] = useState<RefundRequest[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [adminList, setAdminList] = useState<AdminMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [socialList, setSocialList] = useState<SocialRequest[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [wallets, setWallets] = useState<CreditWallet[]>([]);
  const [intStatus, setIntStatus] = useState<IntegrationStatus | null>(null);
  const [secStatus, setSecStatus] = useState<{ pinConfigured: boolean; envOverride: boolean } | null>(null);
  const [pgStats, setPgStats] = useState<PostgresStats | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);

  // Filters & Selections
  const [searchTerm, setSearchTerm] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [paymentSearch, setPaymentSearch] = useState('');
  const [activeOrderFiles, setActiveOrderFiles] = useState<FileAsset[]>([]);
  const [activeProjectFiles, setActiveProjectFiles] = useState<FileAsset[]>([]);
  const [refundNotesMap, setRefundNotesMap] = useState<Record<string, string>>({});
  const [refundCreditsMap, setRefundCreditsMap] = useState<Record<string, string>>({});

  // Plan editor state
  const [editPlan, setEditPlan] = useState<MembershipPlan | null>(null);

  // Service editor state
  const [editService, setEditService] = useState<ServiceItem | null>(null);

  // Category editor state
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // Order fulfillment state
  const [activeOrder, setActiveOrder] = useState<ServiceOrder | null>(null);
  const [ordStatus, setOrdStatus] = useState<OrderStatus>('In Progress');
  const [ordQuote, setOrdQuote] = useState('');
  const [ordStaffName, setOrdStaffName] = useState('');
  const [ordDelivNotes, setOrdDelivNotes] = useState('');
  const [ordDelivUrl, setOrdDelivUrl] = useState('');

  // Project management state
  const [activeProject, setActiveProject] = useState<WebAppProject | null>(null);
  const [prjStatus, setPrjStatus] = useState<ProjectStatus>('Quotation Sent');
  const [prjQuote, setPrjQuote] = useState('');
  const [prjDeadline, setPrjDeadline] = useState('');
  const [prjStaff, setPrjStaff] = useState('');
  const [prjMilestoneTitle, setPrjMilestoneTitle] = useState('');
  const [prjMilestonesEdit, setPrjMilestonesEdit] = useState<ProjectMilestone[]>([]);
  const [prjFinalUrl, setPrjFinalUrl] = useState('');

  // Manual membership activation / extension
  const [memUserUid, setMemUserUid] = useState('');
  const [memPlanId, setMemPlanId] = useState(plans[0]?.id || 'starter');
  const [memDays, setMemDays] = useState('30');
  const [memActionType, setMemActionType] = useState<'admin_activation' | 'admin_extension'>('admin_activation');

  // Credit adjustment
  const [credUserUid, setCredUserUid] = useState('');
  const [credDelta, setCredDelta] = useState('50');
  const [credReason, setCredReason] = useState('');

  // WhatsApp & Email CRM
  const [waUserUid, setWaUserUid] = useState('');
  const [waTemplate, setWaTemplate] = useState('order_update');
  const [waBody, setWaBody] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Ticket reply
  const [activeTicket, setActiveTicket] = useState<SupportTicket | null>(null);
  const [ticketReply, setTicketReply] = useState('');
  const [ticketStatusEdit, setTicketStatusEdit] = useState<TicketStatus>('In Progress');

  // Coupon form
  const [cpnCode, setCpnCode] = useState('');
  const [cpnType, setCpnType] = useState<'percent' | 'fixed'>('percent');
  const [cpnValue, setCpnValue] = useState('10');
  const [cpnMin, setCpnMin] = useState('199');
  const [cpnMaxUses, setCpnMaxUses] = useState('100');

  // Team staff form
  const [stfUid, setStfUid] = useState('');
  const [stfEmail, setStfEmail] = useState('');
  const [stfName, setStfName] = useState('');
  const [stfRole, setStfRole] = useState<StaffRole>('Service Staff');

  // Notification broadcast
  const [ntfUid, setNtfUid] = useState('');
  const [ntfTitle, setNtfTitle] = useState('');
  const [ntfBody, setNtfBody] = useState('');

  // Site settings editor
  const [siteForm, setSiteForm] = useState<SiteSettings>(settings);

  // Admin PIN Setup / Verification
  const [pinInput, setPinInput] = useState('');
  const [pinVerified, setPinVerified] = useState(false);

  // Social delivery editor
  const [socEditId, setSocEditId] = useState('');
  const [socCaption, setSocCaption] = useState('');
  const [socAssetUrl, setSocAssetUrl] = useState('');
  const [socStatusEdit, setSocStatusEdit] = useState<SocialRequest['status']>('Awaiting Approval');

  useEffect(() => {
    setSiteForm(settings);
  }, [settings]);

  useEffect(() => {
    if (!activeOrder) {
      setActiveOrderFiles([]);
      return;
    }
    const keys = [activeOrder.id, activeOrder.requestNonce].filter(Boolean) as string[];
    Promise.all(keys.map((k) => adminFetchFilesForContext(k)))
      .then((groups) => {
        const merged = Array.from(new Map(groups.flat().map((f) => [f.id, f])).values());
        setActiveOrderFiles(merged);
      })
      .catch(() => setActiveOrderFiles([]));
  }, [activeOrder]);

  useEffect(() => {
    if (!activeProject) {
      setActiveProjectFiles([]);
      return;
    }
    adminFetchFilesForContext(activeProject.id)
      .then(setActiveProjectFiles)
      .catch(() => setActiveProjectFiles([]));
  }, [activeProject]);

  const canAccess = useCallback(
    (permKey: string) => isAdmin || permissions.includes(permKey),
    [isAdmin, permissions]
  );

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [
        u, m, o, p, tx, rf, tkt, cpn, stf, adm, aud, soc, msg, wal, intSt, secSt, pgSt,
      ] = await Promise.all([
        adminFetchUsers().catch(() => []),
        adminFetchMemberships().catch(() => []),
        adminFetchOrders().catch(() => []),
        adminFetchProjects().catch(() => []),
        adminFetchTransactions().catch(() => []),
        adminFetchRefunds().catch(() => []),
        adminFetchTickets().catch(() => []),
        adminFetchCoupons().catch(() => []),
        adminFetchStaff().catch(() => []),
        isAdmin ? adminFetchAdmins().catch(() => []) : Promise.resolve([]),
        isAdmin ? adminFetchAuditLogs().catch(() => []) : Promise.resolve([]),
        adminFetchSocialRequests().catch(() => []),
        adminFetchMessages().catch(() => []),
        adminFetchWallets().catch(() => []),
        getIntegrationStatus().catch(() => null),
        isAdmin ? getAdminSecurityStatus().catch(() => null) : Promise.resolve(null),
        isAdmin ? adminFetchPostgresStats().catch(() => null) : Promise.resolve(null),
      ]);
      setUsers(u);
      setMemberships(m);
      setOrders(o);
      setProjects(p);
      setTransactions(tx);
      setRefunds(rf);
      setTickets(tkt);
      setCoupons(cpn);
      setStaffList(stf);
      setAdminList(adm);
      setAuditLogs(aud);
      setSocialList(soc);
      setMessages(msg);
      setWallets(wal);
      setIntStatus(intSt);
      setSecStatus(secSt);
      setPgStats(pgSt);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load workspace.',
      });
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // --- Computed Metrics ---
  const activeMembers = memberships.filter((m) => m.status === 'active').length;
  const expiredMembers = memberships.filter((m) => m.status === 'expired').length;
  const verifiedTxns = transactions.filter((t) => t.status === 'verified');
  const totalRevenue = verifiedTxns.reduce((acc, t) => acc + (t.amountInr || 0), 0);
  const pendingPayments = transactions.filter((t) => t.status === 'pending_manual' || t.status === 'created').length;
  const pendingOrders = orders.filter((o) => !['Completed', 'Cancelled', 'Refunded'].includes(o.status)).length;
  const completedOrders = orders.filter((o) => o.status === 'Completed').length;
  const activeProjectsCount = projects.filter((p) => !['Completed', 'Cancelled'].includes(p.status)).length;
  const openTicketsCount = tickets.filter((t) => !['Resolved', 'Closed'].includes(t.status)).length;

  const monthlyRevenueData = useMemo(() => {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const map = new Map<string, { month: string; revenue: number; orders: number }>();
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      map.set(key, { month: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`, revenue: 0, orders: 0 });
    }
    verifiedTxns.forEach((t) => {
      const d = toJsDate(t.createdAt);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const cur = map.get(key);
      if (cur) cur.revenue += t.amountInr || 0;
    });
    orders.forEach((o) => {
      const d = toJsDate(o.createdAt);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const cur = map.get(key);
      if (cur) cur.orders += 1;
    });
    return Array.from(map.values());
  }, [verifiedTxns, orders]);

  const exportOrdersCsv = () => {
    const header = 'OrderNumber,CustomerEmail,Service,Status,AmountINR,CreditsUsed\n';
    const rows = orders
      .map(
        (o) =>
          `"${o.orderNumber}","${o.userEmail || ''}","${o.serviceName}","${o.status}",${o.amountPaidInr || 0},${o.creditsUsed || 0}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mubarak-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const modules: { id: AdminModule; label: string; perm: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', perm: 'orders', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'customers', label: 'Customers', perm: 'customers', icon: <Users className="w-4 h-4" /> },
    { id: 'memberships', label: 'Memberships', perm: 'memberships', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'plans', label: 'Plans', perm: 'plans', icon: <Layers className="w-4 h-4" /> },
    { id: 'services', label: 'Services', perm: 'services', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'categories', label: 'Categories', perm: 'categories', icon: <Layers className="w-4 h-4" /> },
    { id: 'orders', label: 'Orders', perm: 'orders', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'projects', label: 'Projects', perm: 'projects', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'social', label: 'Social Studio', perm: 'orders', icon: <Calendar className="w-4 h-4" /> },
    { id: 'payments', label: 'Payments', perm: 'payments', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'refunds', label: 'Refunds', perm: 'refunds', icon: <RotateCcw className="w-4 h-4" /> },
    { id: 'credits', label: 'Credits', perm: 'credits', icon: <Wallet className="w-4 h-4" /> },
    { id: 'whatsapp', label: 'WhatsApp & Email', perm: 'whatsapp', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'support', label: 'Support Tickets', perm: 'support', icon: <HelpCircle className="w-4 h-4" /> },
    { id: 'coupons', label: 'Coupons', perm: 'coupons', icon: <Tag className="w-4 h-4" /> },
    { id: 'notifications', label: 'Notifications', perm: 'notifications', icon: <Bell className="w-4 h-4" /> },
    { id: 'team', label: 'Team & Roles', perm: 'team', icon: <UserCheck className="w-4 h-4" /> },
    { id: 'reports', label: 'Reports', perm: 'reports', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'settings', label: 'Website Settings', perm: 'settings', icon: <SettingsIcon className="w-4 h-4" /> },
    { id: 'backups', label: 'Backups & Deploy', perm: 'settings', icon: <Database className="w-4 h-4" /> },
    { id: 'security', label: 'Security Setup', perm: 'security', icon: <Lock className="w-4 h-4" /> },
    { id: 'audit_logs', label: 'Audit Logs', perm: 'audit_logs', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  const visibleModules = modules.filter((m) => m.id === 'overview' || canAccess(m.perm));

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#030712] dark:text-[#F9FAFB]">
      {/* Admin Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#080F23] shrink-0">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <p className="font-bold text-sm truncate">{settings.siteName}</p>
            <p className="text-[11px] text-blue-600 dark:text-cyan-400 font-medium">{roleLabel}</p>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {visibleModules.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMod(m.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                mod === m.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              {m.icon}
              <span className="truncate">{m.label}</span>
            </button>
          ))}
        </nav>
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          <button
            type="button"
            onClick={onGoCustomer}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Customer Portal</span>
          </button>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-red-500 hover:bg-red-500/10"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 min-h-16 py-2 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#030712]/90 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0 max-w-full">
            <select
              value={mod}
              onChange={(e) => setMod(e.target.value as AdminModule)}
              className="lg:hidden px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B132B] max-w-[180px]"
            >
              {visibleModules.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
            <span className="hidden lg:inline text-sm font-bold">
              Admin Workspace · {visibleModules.find((m) => m.id === mod)?.label}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await initializeDefaultCatalog(actorUid, actorEmail);
                    await onReloadCatalog();
                    await loadWorkspace();
                    setBanner({
                      type: 'ok',
                      text: 'Default plans, categories, services, site settings, and Super Admin record initialized in Firestore.',
                    });
                  } catch (err) {
                    setBanner({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Failed to initialize catalog.',
                    });
                  }
                }}
                className="px-2.5 sm:px-3 py-1.5 rounded-lg border border-blue-600/40 text-blue-600 dark:text-cyan-400 text-xs font-semibold hover:bg-blue-600/10 whitespace-nowrap"
              >
                Initialize Catalog
              </button>
            )}
            <button
              type="button"
              onClick={loadWorkspace}
              aria-label="Refresh data"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onGoPublic}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-semibold whitespace-nowrap"
            >
              Site
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {banner && (
            <div
              className={`rounded-xl border p-3.5 text-xs flex items-center justify-between ${
                banner.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                  : 'border-red-500/30 bg-red-500/10 text-red-500'
              }`}
            >
              <span>{banner.text}</span>
              <button type="button" onClick={() => setBanner(null)} className="font-semibold">
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {/* OVERVIEW & REPORTS */}
              {(mod === 'overview' || mod === 'reports') && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500">Total Revenue</p>
                      <p className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-emerald-500">
                        {formatInr(totalRevenue)}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">Pending payments: {pendingPayments}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500">Customers &amp; Members</p>
                      <p className="text-2xl font-extrabold font-mono tabular-nums mt-1">{users.length}</p>
                      <p className="text-xs text-slate-500 mt-1">
                        Active: {activeMembers} · Expired: {expiredMembers}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500">Service Orders</p>
                      <p className="text-2xl font-extrabold font-mono tabular-nums mt-1">{orders.length}</p>
                      <p className="text-xs text-slate-500 mt-1">
                        Pending: {pendingOrders} · Completed: {completedOrders}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500">Projects &amp; Support</p>
                      <p className="text-2xl font-extrabold font-mono tabular-nums mt-1">
                        {activeProjectsCount} Projects
                      </p>
                      <p className="text-xs text-slate-500 mt-1">Open tickets: {openTicketsCount}</p>
                    </div>
                  </div>

                  {/* Chart + Integration Status */}
                  <div className="grid lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h2 className="text-base font-bold">Revenue Analytics (INR)</h2>
                          <p className="text-xs text-slate-500">Verified gateway &amp; manual transactions</p>
                        </div>
                        <button
                          type="button"
                          onClick={exportOrdersCsv}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export CSV</span>
                        </button>
                      </div>
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={monthlyRevenueData}>
                            <defs>
                              <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#2563EB" stopOpacity={0.35} />
                                <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" opacity={0.25} />
                            <XAxis dataKey="month" stroke="#64748b" fontSize={12} />
                            <YAxis stroke="#64748b" fontSize={12} />
                            <Tooltip />
                            <Area
                              type="monotone"
                              dataKey="revenue"
                              stroke="#2563EB"
                              strokeWidth={2}
                              fillOpacity={1}
                              fill="url(#revGrad)"
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <h2 className="text-base font-bold">External Integrations</h2>
                      <div className="space-y-3 text-xs">
                        <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                          <span>Razorpay Gateway</span>
                          <span className={intStatus?.razorpay.configured ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                            {intStatus?.razorpay.status || 'Not Configured'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                          <span>Razorpay Webhook</span>
                          <span className={intStatus?.razorpay.webhookConfigured ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                            {intStatus?.razorpay.webhookConfigured ? 'Configured' : 'Not Configured'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                          <span>WhatsApp Business API</span>
                          <span className={intStatus?.whatsapp.configured ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                            {intStatus?.whatsapp.status || 'Not Configured'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                          <span>Email Notifications</span>
                          <span className={intStatus?.email.configured ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                            {intStatus?.email.status || 'Not Configured'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                          <span>PostgreSQL Database</span>
                          <span className={intStatus?.postgres?.configured ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                            {intStatus?.postgres?.status || 'Not Configured'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2">
                          <span>Admin Security PIN</span>
                          <span className={secStatus?.pinConfigured ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                            {secStatus?.pinConfigured ? 'Configured' : 'Setup Required'}
                          </span>
                        </div>
                        {canAccess('settings') && (
                          <button
                            type="button"
                            onClick={() => setMod('backups')}
                            className="w-full mt-2 py-2 rounded-lg border border-blue-600/40 text-blue-600 dark:text-cyan-400 font-semibold hover:bg-blue-600/10"
                          >
                            Open Backups, Sync &amp; Netlify ZIP
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* CUSTOMERS */}
              {mod === 'customers' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h2 className="text-lg font-bold">Customer Management ({users.length})</h2>
                    <input
                      type="search"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search name or email..."
                      className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Customer</th>
                          <th className="py-2 pr-4">Email</th>
                          <th className="py-2 pr-4">Phone</th>
                          <th className="py-2 pr-4">WhatsApp</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {users
                          .filter(
                            (u) =>
                              !searchTerm ||
                              u.displayName.toLowerCase().includes(searchTerm.toLowerCase()) ||
                              u.email.toLowerCase().includes(searchTerm.toLowerCase())
                          )
                          .map((u) => (
                            <tr key={u.uid}>
                              <td className="py-2.5 pr-4 font-semibold">{u.displayName}</td>
                              <td className="py-2.5 pr-4">{u.email}</td>
                              <td className="py-2.5 pr-4 font-mono">{u.phone || '—'}</td>
                              <td className="py-2.5 pr-4">{u.whatsappConsent ? 'Opted In' : 'No'}</td>
                              <td className="py-2.5 pr-4 capitalize">{u.status}</td>
                              <td className="py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const next = u.status === 'active' ? 'suspended' : 'active';
                                      await adminUpdateUserStatus(u.uid, next);
                                      await logAudit({
                                        actorUid,
                                        actorEmail,
                                        actorRole: roleLabel,
                                        action: 'UPDATE_USER_STATUS',
                                        targetCollection: 'users',
                                        targetId: u.uid,
                                        summary: `Set ${u.email} status to ${next}`,
                                      });
                                      await loadWorkspace();
                                    } catch (err) {
                                      setBanner({
                                        type: 'err',
                                        text: err instanceof Error ? err.message : 'Unable to update user status.',
                                      });
                                    }
                                  }}
                                  className="text-blue-600 dark:text-cyan-400 font-semibold"
                                >
                                  {u.status === 'active' ? 'Suspend' : 'Activate'}
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* MEMBERSHIPS */}
              {mod === 'memberships' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <h2 className="text-base font-bold">Manual Membership Activation / Extension</h2>
                    <div className="grid sm:grid-cols-5 gap-3">
                      <select
                        value={memUserUid}
                        onChange={(e) => setMemUserUid(e.target.value)}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        <option value="">Select customer...</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>{u.displayName} ({u.email})</option>
                        ))}
                      </select>
                      <select
                        value={memPlanId}
                        onChange={(e) => setMemPlanId(e.target.value)}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>{p.name} ({p.creditsIncluded} CR)</option>
                        ))}
                      </select>
                      <select
                        value={memActionType}
                        onChange={(e) => setMemActionType(e.target.value as 'admin_activation' | 'admin_extension')}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        <option value="admin_activation">New Activation</option>
                        <option value="admin_extension">Extend Active Plan</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={memDays}
                        onChange={(e) => setMemDays(e.target.value)}
                        placeholder="Duration days"
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const targetUser = users.find((u) => u.uid === memUserUid);
                          const targetPlan = plans.find((p) => p.id === memPlanId);
                          if (!targetUser || !targetPlan) return;
                          try {
                            await adminActivateOrExtendMembership({
                              userId: targetUser.uid,
                              userEmail: targetUser.email,
                              userName: targetUser.displayName,
                              plan: targetPlan,
                              days: Number(memDays) || 30,
                              actionType: memActionType,
                              actorUid,
                            });
                            await logAudit({
                              actorUid,
                              actorEmail,
                              actorRole: roleLabel,
                              action: 'MANUAL_MEMBERSHIP_ACTIVATION',
                              targetCollection: 'memberships',
                              targetId: targetUser.uid,
                              summary: `${memActionType} ${targetPlan.name} for ${targetUser.email}`,
                            });
                            setBanner({ type: 'ok', text: `Updated ${targetPlan.name} for ${targetUser.displayName}.` });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to activate/extend membership.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                      >
                        {memActionType === 'admin_extension' ? 'Extend Membership' : 'Activate Membership'}
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <h2 className="text-base font-bold">All Memberships ({memberships.length})</h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-4">Customer</th>
                            <th className="py-2 pr-4">Plan</th>
                            <th className="py-2 pr-4">Status</th>
                            <th className="py-2 pr-4">Credits</th>
                            <th className="py-2 pr-4">Expiry</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {memberships.map((m) => (
                            <tr key={m.id}>
                              <td className="py-2.5 pr-4">{m.userEmail || m.userId}</td>
                              <td className="py-2.5 pr-4 font-semibold">{m.planName}</td>
                              <td className="py-2.5 pr-4 capitalize">{m.status}</td>
                              <td className="py-2.5 pr-4 font-mono tabular-nums">{m.creditsGranted}</td>
                              <td className="py-2.5 pr-4">{formatDateTime(m.expiryDate)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* PLANS */}
              {mod === 'plans' && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold">Membership Plan Management</h2>
                    <button
                      type="button"
                      onClick={() =>
                        setEditPlan({
                          id: makeId('pln'),
                          name: 'NEW PLAN',
                          description: 'Describe plan benefits and limits.',
                          billingCycle: 'monthly',
                          durationDays: 30,
                          priceInr: 799,
                          creditsIncluded: 500,
                          includedServices: ['Digital Services'],
                          usageLimit: 'Up to 10 orders per month',
                          revisionLimit: 2,
                          supportPriority: 'Priority',
                          active: true,
                          sortOrder: plans.length + 1,
                        })
                      }
                      className="px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Plan</span>
                    </button>
                  </div>

                  {editPlan && (
                    <div className="rounded-2xl border border-blue-600/40 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <h3 className="text-base font-bold">Edit Plan: {editPlan.name}</h3>
                      <div className="grid sm:grid-cols-3 gap-3 text-xs">
                        <input
                          type="text"
                          value={editPlan.name}
                          onChange={(e) => setEditPlan({ ...editPlan, name: e.target.value })}
                          placeholder="Plan name"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="number"
                          value={editPlan.priceInr}
                          onChange={(e) => setEditPlan({ ...editPlan, priceInr: Number(e.target.value) })}
                          placeholder="Price INR"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="number"
                          value={editPlan.creditsIncluded}
                          onChange={(e) => setEditPlan({ ...editPlan, creditsIncluded: Number(e.target.value) })}
                          placeholder="Service Credits"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="number"
                          value={editPlan.durationDays}
                          onChange={(e) => setEditPlan({ ...editPlan, durationDays: Number(e.target.value) })}
                          placeholder="Duration days"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="number"
                          value={editPlan.revisionLimit}
                          onChange={(e) => setEditPlan({ ...editPlan, revisionLimit: Number(e.target.value) })}
                          placeholder="Revision limit"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <select
                          value={editPlan.supportPriority}
                          onChange={(e) =>
                            setEditPlan({ ...editPlan, supportPriority: e.target.value as MembershipPlan['supportPriority'] })
                          }
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          <option>Standard</option>
                          <option>Priority</option>
                          <option>Dedicated</option>
                          <option>VIP Concierge</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        value={editPlan.description}
                        onChange={(e) => setEditPlan({ ...editPlan, description: e.target.value })}
                        placeholder="Description"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <div className="flex items-center gap-4 text-xs">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={editPlan.active}
                            onChange={(e) => setEditPlan({ ...editPlan, active: e.target.checked })}
                          />
                          <span>Active</span>
                        </label>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminSavePlan(editPlan);
                              await logAudit({
                                actorUid,
                                actorEmail,
                                actorRole: roleLabel,
                                action: 'SAVE_PLAN',
                                targetCollection: 'plans',
                                targetId: editPlan.id,
                                summary: `Saved plan ${editPlan.name} at ₹${editPlan.priceInr}`,
                              });
                              setEditPlan(null);
                              await onReloadCatalog();
                              setBanner({ type: 'ok', text: 'Plan saved to Firestore.' });
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to save plan.',
                              });
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold"
                        >
                          Save Plan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditPlan(null)}
                          className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {plans.map((p) => (
                      <div key={p.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-2">
                        <div className="flex justify-between text-xs">
                          <span className="font-bold">{p.name}</span>
                          <span>{p.active ? 'Active' : 'Inactive'}</span>
                        </div>
                        <p className="text-xl font-bold font-mono">{formatInr(p.priceInr)}</p>
                        <p className="text-xs text-slate-500">{p.creditsIncluded} CR · {p.revisionLimit} revisions</p>
                        <button
                          type="button"
                          onClick={() => setEditPlan(p)}
                          className="text-xs font-semibold text-blue-600 dark:text-cyan-400"
                        >
                          Edit Plan
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SERVICES */}
              {mod === 'services' && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold">Services Catalog ({services.length})</h2>
                    <button
                      type="button"
                      onClick={() =>
                        setEditService({
                          id: makeId('svc'),
                          name: '',
                          description: '',
                          categoryId: categories[0]?.id || 'cat_digital',
                          categoryName: categories[0]?.name || 'Digital Services',
                          priceInr: 499,
                          creditCost: 75,
                          deliveryDays: 3,
                          fulfillmentMode: 'online_digital',
                          requiredInfo: '',
                          eligiblePlans: ['starter', 'pro', 'business', 'premium'],
                          revisionLimit: 2,
                          active: true,
                        })
                      }
                      className="px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Service</span>
                    </button>
                  </div>

                  {editService && (
                    <div className="rounded-2xl border border-blue-600/40 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <h3 className="text-base font-bold">Service Details</h3>
                      <div className="grid sm:grid-cols-3 gap-3 text-xs">
                        <input
                          type="text"
                          value={editService.name}
                          onChange={(e) => setEditService({ ...editService, name: e.target.value })}
                          placeholder="Service name"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <select
                          value={editService.categoryId}
                          onChange={(e) => {
                            const cat = categories.find((c) => c.id === e.target.value);
                            setEditService({
                              ...editService,
                              categoryId: e.target.value,
                              categoryName: cat?.name || 'Digital Services',
                            });
                          }}
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                        <select
                          value={editService.fulfillmentMode || 'online_digital'}
                          onChange={(e) =>
                            setEditService({
                              ...editService,
                              fulfillmentMode: e.target.value as 'online_digital' | 'managed_custom',
                            })
                          }
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          <option value="online_digital">Online Digital Delivery</option>
                          <option value="managed_custom">Managed / Custom Fulfillment</option>
                        </select>
                        <input
                          type="number"
                          value={editService.priceInr}
                          onChange={(e) => setEditService({ ...editService, priceInr: Number(e.target.value) })}
                          placeholder="Price INR"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="number"
                          value={editService.creditCost}
                          onChange={(e) => setEditService({ ...editService, creditCost: Number(e.target.value) })}
                          placeholder="Credit cost (0 for custom quote)"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="number"
                          value={editService.deliveryDays}
                          onChange={(e) => setEditService({ ...editService, deliveryDays: Number(e.target.value) })}
                          placeholder="Delivery days"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="number"
                          value={editService.revisionLimit}
                          onChange={(e) => setEditService({ ...editService, revisionLimit: Number(e.target.value) })}
                          placeholder="Revision limit"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={editService.description}
                        onChange={(e) => setEditService({ ...editService, description: e.target.value })}
                        placeholder="Service description"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <input
                        type="text"
                        value={editService.requiredInfo || ''}
                        onChange={(e) => setEditService({ ...editService, requiredInfo: e.target.value })}
                        placeholder="Required customer brief fields"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <div className="flex items-center gap-4 text-xs">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={editService.active}
                            onChange={(e) => setEditService({ ...editService, active: e.target.checked })}
                          />
                          <span>Active</span>
                        </label>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!editService.name.trim()) return;
                            try {
                              await adminSaveService(editService);
                              setEditService(null);
                              await onReloadCatalog();
                              setBanner({ type: 'ok', text: 'Service saved.' });
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to save service.',
                              });
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold"
                        >
                          Save Service
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditService(null)}
                          className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Service</th>
                          <th className="py-2 pr-4">Category</th>
                          <th className="py-2 pr-4">INR</th>
                          <th className="py-2 pr-4">Credits</th>
                          <th className="py-2 pr-4">Active</th>
                          <th className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {services.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2.5 pr-4 font-semibold">{s.name}</td>
                            <td className="py-2.5 pr-4">{s.categoryName}</td>
                            <td className="py-2.5 pr-4 font-mono">{formatInr(s.priceInr)}</td>
                            <td className="py-2.5 pr-4 font-mono">{s.creditCost}</td>
                            <td className="py-2.5 pr-4">{s.active ? 'Yes' : 'No'}</td>
                            <td className="py-2.5 text-right space-x-3">
                              <button
                                type="button"
                                onClick={() => setEditService(s)}
                                className="text-blue-600 dark:text-cyan-400 font-semibold"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminDeleteService(s.id);
                                    await onReloadCatalog();
                                    setBanner({ type: 'ok', text: `Deleted ${s.name}.` });
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Unable to delete service.',
                                    });
                                  }
                                }}
                                className="text-red-500 font-semibold"
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* CATEGORIES */}
              {mod === 'categories' && (
                <div className="space-y-6 max-w-3xl">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                    <h2 className="text-base font-bold">Add / Update Service Category</h2>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={catName}
                        onChange={(e) => setCatName(e.target.value)}
                        placeholder="Category name"
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <input
                        type="text"
                        value={catDesc}
                        onChange={(e) => setCatDesc(e.target.value)}
                        placeholder="Short description"
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!catName.trim()) return;
                          try {
                            const slug = catName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                            await adminSaveCategory({
                              id: makeId('cat'),
                              name: catName.trim(),
                              slug,
                              description: catDesc.trim(),
                              sortOrder: categories.length + 1,
                              active: true,
                            });
                            setCatName('');
                            setCatDesc('');
                            await onReloadCatalog();
                            setBanner({ type: 'ok', text: 'Category saved.' });
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to save category.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                      >
                        Save Category
                      </button>
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] divide-y divide-slate-200 dark:divide-slate-800">
                    {categories.map((c) => (
                      <div key={c.id} className="p-4 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-bold">{c.name}</p>
                          <p className="text-slate-500">{c.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminSaveCategory({ ...c, active: !c.active });
                              await onReloadCatalog();
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to update category.',
                              });
                            }
                          }}
                          className="text-blue-600 dark:text-cyan-400 font-semibold"
                        >
                          {c.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ORDERS */}
              {mod === 'orders' && (
                <div className="space-y-6">
                  {activeOrder && (
                    <div className="rounded-2xl border border-blue-600/40 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <div className="flex justify-between items-center">
                        <h3 className="text-base font-bold">
                          Manage Order {activeOrder.orderNumber} · {activeOrder.serviceName}
                        </h3>
                        <button type="button" onClick={() => setActiveOrder(null)} className="text-xs text-slate-500">
                          Close
                        </button>
                      </div>
                      <p className="text-xs text-slate-500 whitespace-pre-line">{activeOrder.requirements}</p>
                      {activeOrder.referenceLinks && (
                        <p className="text-xs text-slate-500">
                          Reference Links:{' '}
                          {isSafeHttpUrl(activeOrder.referenceLinks) ? (
                            <a
                              href={activeOrder.referenceLinks}
                              target="_blank"
                              rel="noreferrer"
                              className="text-blue-600 dark:text-cyan-400 hover:underline break-all"
                            >
                              {activeOrder.referenceLinks}
                            </a>
                          ) : (
                            <span>{activeOrder.referenceLinks}</span>
                          )}
                        </p>
                      )}
                      {activeOrderFiles.length > 0 && (
                        <div className="space-y-1 text-xs">
                          <p className="font-semibold text-slate-500">Customer Uploaded Reference Files</p>
                          {activeOrderFiles.map((f) => (
                            <a
                              key={f.id}
                              href={isSafeHttpUrl(f.downloadUrl) ? f.downloadUrl : '#'}
                              target="_blank"
                              rel="noreferrer"
                              className="block text-blue-600 dark:text-cyan-400 hover:underline"
                            >
                              {f.fileName}
                            </a>
                          ))}
                        </div>
                      )}
                      <div className="grid sm:grid-cols-3 gap-3 text-xs">
                        <select
                          value={ordStatus}
                          onChange={(e) => setOrdStatus(e.target.value as OrderStatus)}
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          {[
                            'Submitted', 'Under Review', 'Quotation Sent', 'Awaiting Payment',
                            'Confirmed', 'Assigned', 'In Progress', 'Revision Requested',
                            'Completed', 'Cancelled', 'Refunded',
                          ].map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          value={ordQuote}
                          onChange={(e) => setOrdQuote(e.target.value)}
                          placeholder="Quotation INR"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="text"
                          value={ordStaffName}
                          onChange={(e) => setOrdStaffName(e.target.value)}
                          placeholder="Assigned staff name"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3 text-xs">
                        <input
                          type="text"
                          value={ordDelivNotes}
                          onChange={(e) => setOrdDelivNotes(e.target.value)}
                          placeholder="Delivery notes for customer"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="url"
                          value={ordDelivUrl}
                          onChange={(e) => setOrdDelivUrl(e.target.value)}
                          placeholder="Add deliverable URL (https://...)"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const nextUrls = [...(activeOrder.deliverableUrls || [])];
                            if (ordDelivUrl.trim()) nextUrls.push(ordDelivUrl.trim());
                            await adminUpdateOrder(activeOrder.id, {
                              status: ordStatus,
                              quotationInr: ordQuote ? Number(ordQuote) : activeOrder.quotationInr,
                              assignedStaffName: ordStaffName,
                              deliverableNotes: ordDelivNotes,
                              deliverableUrls: nextUrls,
                            });
                            await createNotification({
                              recipientUid: activeOrder.userId,
                              recipientRole: 'customer',
                              title: `Order ${activeOrder.orderNumber}: ${ordStatus}`,
                              body: ordDelivNotes || `Your order status was updated to ${ordStatus}.`,
                              category: 'order',
                            });
                            const customerUser = users.find((u) => u.uid === activeOrder.userId);
                            void dispatchNotification({
                              recipientEmail: activeOrder.userEmail || customerUser?.email,
                              recipientPhone: customerUser?.phone,
                              whatsappConsent: Boolean(customerUser?.whatsappConsent),
                              subject: `Order ${activeOrder.orderNumber} Updated: ${ordStatus}`,
                              body: ordDelivNotes || `Your order ${activeOrder.orderNumber} (${activeOrder.serviceName}) status is now ${ordStatus}.`,
                              templateName: ordStatus === 'Completed' ? 'service_completed' : 'order_update',
                            });
                            await logAudit({
                              actorUid,
                              actorEmail,
                              actorRole: roleLabel,
                              action: 'UPDATE_ORDER',
                              targetCollection: 'orders',
                              targetId: activeOrder.id,
                              summary: `Updated ${activeOrder.orderNumber} to ${ordStatus}`,
                            });
                            setActiveOrder(null);
                            setOrdDelivUrl('');
                            setBanner({ type: 'ok', text: `Updated ${activeOrder.orderNumber}.` });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to update order.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                      >
                        Save Order Update &amp; Notify Customer
                      </button>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-lg font-bold">Order Management ({orders.length})</h2>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="search"
                          value={orderSearch}
                          onChange={(e) => setOrderSearch(e.target.value)}
                          placeholder="Search order # / email..."
                          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <select
                          value={orderStatusFilter}
                          onChange={(e) => setOrderStatusFilter(e.target.value)}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          <option value="all">All Statuses</option>
                          {[
                            'Submitted', 'Under Review', 'Quotation Sent', 'Awaiting Payment',
                            'Confirmed', 'Assigned', 'In Progress', 'Revision Requested',
                            'Completed', 'Cancelled', 'Refunded',
                          ].map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-4">Order</th>
                            <th className="py-2 pr-4">Customer</th>
                            <th className="py-2 pr-4">Service</th>
                            <th className="py-2 pr-4">Status</th>
                            <th className="py-2 pr-4">Staff</th>
                            <th className="py-2 text-right">Manage</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {orders
                            .filter(
                              (o) =>
                                (orderStatusFilter === 'all' || o.status === orderStatusFilter) &&
                                (!orderSearch.trim() ||
                                  o.orderNumber.toLowerCase().includes(orderSearch.toLowerCase()) ||
                                  (o.userEmail || '').toLowerCase().includes(orderSearch.toLowerCase()) ||
                                  o.serviceName.toLowerCase().includes(orderSearch.toLowerCase()))
                            )
                            .map((o) => (
                              <tr key={o.id}>
                                <td className="py-2.5 pr-4 font-mono">{o.orderNumber}</td>
                                <td className="py-2.5 pr-4">{o.userEmail || o.userId}</td>
                                <td className="py-2.5 pr-4 font-semibold">{o.serviceName}</td>
                                <td className="py-2.5 pr-4">{o.status}</td>
                                <td className="py-2.5 pr-4">{o.assignedStaffName || 'Unassigned'}</td>
                                <td className="py-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveOrder(o);
                                      setOrdStatus(o.status);
                                      setOrdQuote(String(o.quotationInr || ''));
                                      setOrdStaffName(o.assignedStaffName || '');
                                      setOrdDelivNotes(o.deliverableNotes || '');
                                    }}
                                    className="text-blue-600 dark:text-cyan-400 font-semibold"
                                  >
                                    Manage
                                  </button>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* PROJECTS */}
              {mod === 'projects' && (
                <div className="space-y-6">
                  {activeProject && (
                    <div className="rounded-2xl border border-blue-600/40 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <div className="flex justify-between items-center">
                        <h3 className="text-base font-bold">
                          Project {activeProject.projectNumber} · {activeProject.title}
                        </h3>
                        <button type="button" onClick={() => setActiveProject(null)} className="text-xs text-slate-500">
                          Close
                        </button>
                      </div>
                      <p className="text-xs text-slate-500">{activeProject.description}</p>
                      {activeProject.referenceLinks && (
                        <p className="text-xs text-slate-500">
                          Reference Links:{' '}
                          {isSafeHttpUrl(activeProject.referenceLinks) ? (
                            <a
                              href={activeProject.referenceLinks}
                              target="_blank"
                              rel="noreferrer"
                              className="text-blue-600 dark:text-cyan-400 hover:underline break-all"
                            >
                              {activeProject.referenceLinks}
                            </a>
                          ) : (
                            <span>{activeProject.referenceLinks}</span>
                          )}
                        </p>
                      )}
                      {activeProjectFiles.length > 0 && (
                        <div className="space-y-1 text-xs">
                          <p className="font-semibold text-slate-500">Uploaded Project Files</p>
                          {activeProjectFiles.map((f) => (
                            <a
                              key={f.id}
                              href={isSafeHttpUrl(f.downloadUrl) ? f.downloadUrl : '#'}
                              target="_blank"
                              rel="noreferrer"
                              className="block text-blue-600 dark:text-cyan-400 hover:underline"
                            >
                              {f.fileName}
                            </a>
                          ))}
                        </div>
                      )}
                      <div className="grid sm:grid-cols-4 gap-3 text-xs">
                        <select
                          value={prjStatus}
                          onChange={(e) => setPrjStatus(e.target.value as ProjectStatus)}
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          {[
                            'Submitted', 'Under Review', 'Quotation Sent', 'Awaiting Payment',
                            'Confirmed', 'In Progress', 'Revision Requested', 'Completed', 'Cancelled',
                          ].map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          value={prjQuote}
                          onChange={(e) => setPrjQuote(e.target.value)}
                          placeholder="Quotation INR"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="date"
                          value={prjDeadline}
                          onChange={(e) => setPrjDeadline(e.target.value)}
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="text"
                          value={prjStaff}
                          onChange={(e) => setPrjStaff(e.target.value)}
                          placeholder="Assigned engineer"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>
                      {prjMilestonesEdit.length > 0 && (
                        <div className="space-y-2 text-xs">
                          <p className="font-semibold text-slate-500">Existing Milestones</p>
                          {prjMilestonesEdit.map((m, idx) => (
                            <div key={m.id} className="flex items-center justify-between gap-3">
                              <span>{m.title} ({m.dueDate})</span>
                              <select
                                value={m.status}
                                onChange={(e) => {
                                  const next = [...prjMilestonesEdit];
                                  next[idx] = { ...m, status: e.target.value as ProjectMilestone['status'] };
                                  setPrjMilestonesEdit(next);
                                }}
                                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                              >
                                <option value="Pending">Pending</option>
                                <option value="In Progress">In Progress</option>
                                <option value="Completed">Completed</option>
                              </select>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="grid sm:grid-cols-2 gap-3 text-xs">
                        <input
                          type="text"
                          value={prjMilestoneTitle}
                          onChange={(e) => setPrjMilestoneTitle(e.target.value)}
                          placeholder="Add milestone title (optional)"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <input
                          type="url"
                          value={prjFinalUrl}
                          onChange={(e) => setPrjFinalUrl(e.target.value)}
                          placeholder="Add final delivery URL (https://...)"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const nextMilestones = [...prjMilestonesEdit];
                            if (prjMilestoneTitle.trim()) {
                              nextMilestones.push({
                                id: makeId('ms'),
                                title: prjMilestoneTitle.trim(),
                                status: 'In Progress',
                                dueDate: prjDeadline || 'TBD',
                              });
                            }
                            const nextUrls = [...(activeProject.finalDeliveryUrls || [])];
                            if (prjFinalUrl.trim()) nextUrls.push(prjFinalUrl.trim());
                            await adminUpdateProject(activeProject.id, {
                              status: prjStatus,
                              quotationInr: prjQuote ? Number(prjQuote) : activeProject.quotationInr,
                              deadline: prjDeadline,
                              assignedStaffName: prjStaff,
                              milestones: nextMilestones,
                              finalDeliveryUrls: nextUrls,
                            });
                            await createNotification({
                              recipientUid: activeProject.userId,
                              recipientRole: 'customer',
                              title: `Project ${activeProject.projectNumber}: ${prjStatus}`,
                              body: prjQuote
                                ? `Quotation of ${formatInr(Number(prjQuote))} updated for ${activeProject.title}.`
                                : `Project status updated to ${prjStatus}.`,
                              category: 'project',
                            });
                            const customerUser = users.find((u) => u.uid === activeProject.userId);
                            void dispatchNotification({
                              recipientEmail: activeProject.userEmail || customerUser?.email,
                              recipientPhone: customerUser?.phone,
                              whatsappConsent: Boolean(customerUser?.whatsappConsent),
                              subject: `Project ${activeProject.projectNumber} Updated: ${prjStatus}`,
                              body: prjQuote
                                ? `Your project "${activeProject.title}" has a quotation of ${formatInr(Number(prjQuote))} and status: ${prjStatus}.`
                                : `Your project "${activeProject.title}" status updated to ${prjStatus}.`,
                              templateName: 'project_update',
                            });
                            setActiveProject(null);
                            setPrjMilestoneTitle('');
                            setPrjFinalUrl('');
                            setBanner({ type: 'ok', text: `Updated project ${activeProject.projectNumber}.` });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to update project.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                      >
                        Save Project Update
                      </button>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 overflow-x-auto">
                    <h2 className="text-lg font-bold">Website &amp; App Projects ({projects.length})</h2>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Project</th>
                          <th className="py-2 pr-4">Customer</th>
                          <th className="py-2 pr-4">Type</th>
                          <th className="py-2 pr-4">Quote</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Manage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {projects.map((p) => (
                          <tr key={p.id}>
                            <td className="py-2.5 pr-4 font-semibold">{p.title}</td>
                            <td className="py-2.5 pr-4">{p.userEmail || p.userId}</td>
                            <td className="py-2.5 pr-4">{p.projectType}</td>
                            <td className="py-2.5 pr-4 font-mono">{p.quotationInr ? formatInr(p.quotationInr) : '—'}</td>
                            <td className="py-2.5 pr-4">{p.status}</td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveProject(p);
                                  setPrjStatus(p.status);
                                  setPrjQuote(String(p.quotationInr || ''));
                                  setPrjDeadline(p.deadline || '');
                                  setPrjStaff(p.assignedStaffName || '');
                                  setPrjMilestonesEdit(p.milestones || []);
                                }}
                                className="text-blue-600 dark:text-cyan-400 font-semibold"
                              >
                                Quote / Edit
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SOCIAL MEDIA STUDIO */}
              {mod === 'social' && (
                <div className="space-y-6">
                  {socEditId && (
                    <div className="rounded-2xl border border-blue-600/40 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                      <h3 className="text-base font-bold">Deliver Social Content</h3>
                      <div className="grid sm:grid-cols-2 gap-3 text-xs">
                        <select
                          value={socStatusEdit}
                          onChange={(e) => setSocStatusEdit(e.target.value as SocialRequest['status'])}
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          <option>Requested</option>
                          <option>In Design</option>
                          <option>Awaiting Approval</option>
                          <option>Delivered</option>
                        </select>
                        <input
                          type="url"
                          value={socAssetUrl}
                          onChange={(e) => setSocAssetUrl(e.target.value)}
                          placeholder="Design / Report URL (https://...)"
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>
                      <textarea
                        rows={3}
                        value={socCaption}
                        onChange={(e) => setSocCaption(e.target.value)}
                        placeholder="Caption draft or report summary..."
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminUpdateSocialRequest(socEditId, {
                                status: socStatusEdit,
                                captionDraft: socCaption,
                                assetUrl: socAssetUrl,
                              });
                              setSocEditId('');
                              setBanner({ type: 'ok', text: 'Social deliverable saved.' });
                              await loadWorkspace();
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to save deliverable.',
                              });
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                        >
                          Save Deliverable
                        </button>
                        <button
                          type="button"
                          onClick={() => setSocEditId('')}
                          className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <h2 className="text-lg font-bold">Social Media Requests ({socialList.length})</h2>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {socialList.map((s) => (
                        <div key={s.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                          <div>
                            <p className="font-bold">{s.title} ({s.platform} · {s.requestType})</p>
                            <p className="text-slate-500">{s.userName || s.userId} · Status: {s.status}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSocEditId(s.id);
                              setSocCaption(s.captionDraft || '');
                              setSocAssetUrl(s.assetUrl || '');
                              setSocStatusEdit(s.status);
                            }}
                            className="text-blue-600 dark:text-cyan-400 font-semibold"
                          >
                            Deliver
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* PAYMENTS */}
              {mod === 'payments' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 overflow-x-auto">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-bold">Payment Management ({transactions.length})</h2>
                    <input
                      type="search"
                      value={paymentSearch}
                      onChange={(e) => setPaymentSearch(e.target.value)}
                      placeholder="Search receipt # / email..."
                      className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Receipt</th>
                        <th className="py-2 pr-4">Customer</th>
                        <th className="py-2 pr-4">Purpose</th>
                        <th className="py-2 pr-4">Gateway</th>
                        <th className="py-2 pr-4">Amount</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 text-right">Manual Verify</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {transactions
                        .filter(
                          (tx) =>
                            !paymentSearch.trim() ||
                            tx.receiptNumber.toLowerCase().includes(paymentSearch.toLowerCase()) ||
                            (tx.userEmail || '').toLowerCase().includes(paymentSearch.toLowerCase()) ||
                            (tx.razorpayPaymentId || '').toLowerCase().includes(paymentSearch.toLowerCase())
                        )
                        .map((tx) => (
                          <tr key={tx.id}>
                            <td className="py-2.5 pr-4 font-mono">{tx.receiptNumber}</td>
                            <td className="py-2.5 pr-4">{tx.userEmail || tx.userId}</td>
                            <td className="py-2.5 pr-4 capitalize">{tx.purpose}</td>
                            <td className="py-2.5 pr-4 capitalize">{tx.gateway}</td>
                            <td className="py-2.5 pr-4 font-mono">{formatInr(tx.amountInr)}</td>
                            <td className="py-2.5 pr-4">{tx.status}</td>
                            <td className="py-2.5 text-right space-x-2">
                              {tx.status === 'pending_manual' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await adminVerifyManualTransaction(tx, true, actorUid);
                                        setBanner({ type: 'ok', text: `Approved transaction ${tx.receiptNumber}.` });
                                        await loadWorkspace();
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Unable to approve payment.',
                                        });
                                      }
                                    }}
                                    className="text-emerald-500 font-semibold"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await adminVerifyManualTransaction(tx, false, actorUid);
                                        setBanner({ type: 'ok', text: `Rejected transaction ${tx.receiptNumber}.` });
                                        await loadWorkspace();
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Unable to reject payment.',
                                        });
                                      }
                                    }}
                                    className="text-red-500 font-semibold"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* REFUNDS */}
              {mod === 'refunds' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                  <h2 className="text-lg font-bold">Refund Management ({refunds.length})</h2>
                  {refunds.length === 0 ? (
                    <p className="text-xs text-slate-500">No refund requests submitted.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {refunds.map((rf) => (
                        <div key={rf.id} className="py-4 space-y-2 text-xs">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <p className="font-bold">
                                {rf.userEmail || rf.userId} · {formatInr(rf.amountInr)} ({rf.status})
                              </p>
                              <p className="text-slate-500">
                                Ref: {rf.referenceType}/{rf.referenceId} · Reason: {rf.reason}
                              </p>
                              {rf.adminNotes && (
                                <p className="text-slate-500 mt-0.5">Admin Notes: {rf.adminNotes}</p>
                              )}
                            </div>
                          </div>
                          {rf.status === 'requested' && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <input
                                type="number"
                                min={0}
                                value={refundCreditsMap[rf.id] ?? String(rf.creditsToRestore || 0)}
                                onChange={(e) =>
                                  setRefundCreditsMap((prev) => ({ ...prev, [rf.id]: e.target.value }))
                                }
                                placeholder="Restore CR"
                                className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                              />
                              <input
                                type="text"
                                value={refundNotesMap[rf.id] ?? ''}
                                onChange={(e) =>
                                  setRefundNotesMap((prev) => ({ ...prev, [rf.id]: e.target.value }))
                                }
                                placeholder="Admin resolution notes..."
                                className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminProcessRefund(
                                      rf,
                                      'processed',
                                      refundNotesMap[rf.id] || 'Processed by admin',
                                      actorUid,
                                      Number(refundCreditsMap[rf.id] || 0)
                                    );
                                    setBanner({ type: 'ok', text: `Refund ${rf.id} processed.` });
                                    await loadWorkspace();
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Unable to process refund.',
                                    });
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                              >
                                Process Refund
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminProcessRefund(
                                      rf,
                                      'rejected',
                                      refundNotesMap[rf.id] || 'Rejected by admin',
                                      actorUid,
                                      0
                                    );
                                    setBanner({ type: 'ok', text: `Refund ${rf.id} rejected.` });
                                    await loadWorkspace();
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Unable to reject refund.',
                                    });
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg border border-red-500/40 text-red-500 font-semibold"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* CREDITS */}
              {mod === 'credits' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                    <h2 className="text-base font-bold">Admin Credit Adjustment</h2>
                    <div className="grid sm:grid-cols-4 gap-3 text-xs">
                      <select
                        value={credUserUid}
                        onChange={(e) => setCredUserUid(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        <option value="">Select customer...</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>{u.displayName} ({u.email})</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={credDelta}
                        onChange={(e) => setCredDelta(e.target.value)}
                        placeholder="Delta (+/- credits)"
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <input
                        type="text"
                        value={credReason}
                        onChange={(e) => setCredReason(e.target.value)}
                        placeholder="Audit reason"
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!credUserUid || !credReason.trim()) return;
                          try {
                            await adminAdjustCredits({
                              userId: credUserUid,
                              delta: Number(credDelta),
                              reason: credReason,
                              actorUid,
                              type: 'admin_adjustment',
                            });
                            setCredReason('');
                            setBanner({ type: 'ok', text: 'Credit wallet adjusted and logged to ledger.' });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Adjustment failed.' });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold"
                      >
                        Apply Adjustment
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 overflow-x-auto">
                    <h2 className="text-base font-bold mb-3">Customer Credit Wallets</h2>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">User ID</th>
                          <th className="py-2 pr-4">Available</th>
                          <th className="py-2 pr-4">Used</th>
                          <th className="py-2">Total Earned</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {wallets.map((w) => {
                          const user = users.find((u) => u.uid === w.userId);
                          return (
                            <tr key={w.userId}>
                              <td className="py-2.5 pr-4">{user ? `${user.displayName} (${user.email})` : w.userId}</td>
                              <td className="py-2.5 pr-4 font-mono font-bold">{w.availableCredits}</td>
                              <td className="py-2.5 pr-4 font-mono">{w.usedCredits}</td>
                              <td className="py-2.5 font-mono">{w.totalEarnedCredits}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* WHATSAPP & EMAIL CRM */}
              {mod === 'whatsapp' && (
                <div className="grid lg:grid-cols-2 gap-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold">Official WhatsApp Business API</h2>
                      <span className={`text-xs font-semibold ${intStatus?.whatsapp.configured ? 'text-emerald-500' : 'text-amber-500'}`}>
                        {intStatus?.whatsapp.status || 'Not Configured'}
                      </span>
                    </div>
                    <select
                      value={waUserUid}
                      onChange={(e) => setWaUserUid(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    >
                      <option value="">Select opted-in customer...</option>
                      {users.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} · {u.phone || 'No phone'} ({u.whatsappConsent ? 'Opted In' : 'No Consent'})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={waTemplate}
                      onChange={(e) => setWaTemplate(e.target.value)}
                      placeholder="Approved template name (or blank for text)"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                    <textarea
                      rows={3}
                      value={waBody}
                      onChange={(e) => setWaBody(e.target.value)}
                      placeholder="Notification message body..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const target = users.find((u) => u.uid === waUserUid);
                        if (!target) return;
                        try {
                          const resp = await sendWhatsAppMessage({
                            to: target.phone || '',
                            templateName: waTemplate || undefined,
                            body: waBody,
                            consentConfirmed: Boolean(target.whatsappConsent),
                          });
                          await sendThreadMessage({
                            threadType: 'whatsapp',
                            threadId: target.uid,
                            userId: target.uid,
                            senderUid: actorUid,
                            senderName: actorEmail,
                            senderRole: 'admin',
                            body: waBody || `Template: ${waTemplate}`,
                            channel: 'whatsapp',
                            deliveryStatus: resp.status,
                            templateName: waTemplate,
                          });
                          setBanner({
                            type: resp.sent ? 'ok' : 'err',
                            text: resp.sent
                              ? 'WhatsApp message dispatched via Meta Graph API.'
                              : `WhatsApp status: ${resp.status} — ${resp.error || ''}`,
                          });
                          await loadWorkspace();
                        } catch (err) {
                          setBanner({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to send WhatsApp message.',
                          });
                        }
                      }}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                    >
                      Send WhatsApp Notification
                    </button>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold">Transactional Email Dispatch</h2>
                      <span className={`text-xs font-semibold ${intStatus?.email.configured ? 'text-emerald-500' : 'text-amber-500'}`}>
                        {intStatus?.email.status || 'Not Configured'}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder="Email subject"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                    <textarea
                      rows={3}
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      placeholder="Email body..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const target = users.find((u) => u.uid === waUserUid);
                        if (!target) return;
                        try {
                          const resp = await sendEmailNotification({
                            to: target.email,
                            subject: emailSubject,
                            text: emailBody,
                          });
                          setBanner({
                            type: resp.sent ? 'ok' : 'err',
                            text: resp.sent ? 'Email sent.' : `Email status: ${resp.status} — ${resp.error || ''}`,
                          });
                        } catch (err) {
                          setBanner({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to send email.',
                          });
                        }
                      }}
                      className="w-full py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                    >
                      Send Email to Selected Customer
                    </button>
                  </div>
                </div>
              )}

              {/* SUPPORT TICKETS */}
              {mod === 'support' && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] divide-y divide-slate-200 dark:divide-slate-800">
                    {tickets.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setActiveTicket(t);
                          setTicketStatusEdit(t.status);
                        }}
                        className="w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <div className="flex justify-between text-xs text-slate-500">
                          <span className="font-mono">{t.ticketNumber}</span>
                          <span>{t.status} · {t.priority}</span>
                        </div>
                        <p className="text-sm font-bold mt-1">{t.subject}</p>
                        <p className="text-xs text-slate-500">{t.userEmail || t.userId}</p>
                      </button>
                    ))}
                  </div>
                  <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    {activeTicket ? (
                      <>
                        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                          <div>
                            <p className="text-xs font-mono text-slate-500">{activeTicket.ticketNumber}</p>
                            <h3 className="text-base font-bold">{activeTicket.subject}</h3>
                          </div>
                          <select
                            value={ticketStatusEdit}
                            onChange={async (e) => {
                              const next = e.target.value as TicketStatus;
                              setTicketStatusEdit(next);
                              try {
                                await adminUpdateTicket(activeTicket.id, { status: next });
                                await loadWorkspace();
                              } catch (err) {
                                setBanner({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Unable to update ticket status.',
                                });
                              }
                            }}
                            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                          >
                            {['Open', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed'].map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-2 max-h-72 overflow-y-auto">
                          {messages
                            .filter((m) => m.threadId === activeTicket.id)
                            .map((m) => (
                              <div key={m.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                                <p className="font-semibold">{m.senderName} ({m.senderRole})</p>
                                <p className="mt-1">{m.body}</p>
                              </div>
                            ))}
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={ticketReply}
                            onChange={(e) => setTicketReply(e.target.value)}
                            placeholder="Write admin reply..."
                            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (!ticketReply.trim()) return;
                              try {
                                await sendThreadMessage({
                                  threadType: 'ticket',
                                  threadId: activeTicket.id,
                                  userId: activeTicket.userId,
                                  senderUid: actorUid,
                                  senderName: actorEmail,
                                  senderRole: 'admin',
                                  body: ticketReply.trim(),
                                  channel: 'portal',
                                });
                                await createNotification({
                                  recipientUid: activeTicket.userId,
                                  recipientRole: 'customer',
                                  title: `Support Reply: ${activeTicket.ticketNumber}`,
                                  body: ticketReply.trim().slice(0, 140),
                                  category: 'support',
                                });
                                setTicketReply('');
                                await loadWorkspace();
                              } catch (err) {
                                setBanner({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Unable to send ticket reply.',
                                });
                              }
                            }}
                            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                          >
                            Reply
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-slate-500">Select a ticket to respond.</p>
                    )}
                  </div>
                </div>
              )}

              {/* COUPONS */}
              {mod === 'coupons' && (
                <div className="space-y-6 max-w-4xl">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                    <h2 className="text-base font-bold">Create Promo Coupon</h2>
                    <div className="grid sm:grid-cols-6 gap-2 text-xs">
                      <input
                        type="text"
                        value={cpnCode}
                        onChange={(e) => setCpnCode(e.target.value.toUpperCase())}
                        placeholder="CODE (e.g. CLUB20)"
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <select
                        value={cpnType}
                        onChange={(e) => setCpnType(e.target.value as 'percent' | 'fixed')}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        <option value="percent">Percent %</option>
                        <option value="fixed">Fixed INR</option>
                      </select>
                      <input
                        type="number"
                        value={cpnValue}
                        onChange={(e) => setCpnValue(e.target.value)}
                        placeholder="Value"
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <input
                        type="number"
                        value={cpnMin}
                        onChange={(e) => setCpnMin(e.target.value)}
                        placeholder="Min INR"
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <input
                        type="number"
                        min={1}
                        value={cpnMaxUses}
                        onChange={(e) => setCpnMaxUses(e.target.value)}
                        placeholder="Max uses"
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!cpnCode.trim()) return;
                          try {
                            await adminSaveCoupon({
                              id: makeId('cpn'),
                              code: cpnCode,
                              discountType: cpnType,
                              discountValue: Number(cpnValue) || 10,
                              minOrderInr: Number(cpnMin) || 0,
                              maxUses: Number(cpnMaxUses) || 100,
                              usedCount: 0,
                              active: true,
                            });
                            setCpnCode('');
                            setBanner({ type: 'ok', text: 'Coupon created.' });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to create coupon.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold"
                      >
                        Create
                      </button>
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] divide-y divide-slate-200 dark:divide-slate-800">
                    {coupons.map((c) => (
                      <div key={c.id} className="p-4 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-mono font-bold">{c.code}</span> ·{' '}
                          <span>{c.discountType === 'percent' ? `${c.discountValue}%` : formatInr(c.discountValue)} off</span> ·{' '}
                          <span>Min {formatInr(c.minOrderInr)}</span> ·{' '}
                          <span>Used {c.usedCount}/{c.maxUses}</span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminSaveCoupon({ ...c, active: !c.active });
                              await loadWorkspace();
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to update coupon.',
                              });
                            }
                          }}
                          className="text-blue-600 dark:text-cyan-400 font-semibold"
                        >
                          {c.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* NOTIFICATIONS */}
              {mod === 'notifications' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3 max-w-xl">
                  <h2 className="text-base font-bold">Send In-App Customer Notification</h2>
                  <select
                    value={ntfUid}
                    onChange={(e) => setNtfUid(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                  >
                    <option value="">Select recipient...</option>
                    {users.map((u) => (
                      <option key={u.uid} value={u.uid}>{u.displayName} ({u.email})</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={ntfTitle}
                    onChange={(e) => setNtfTitle(e.target.value)}
                    placeholder="Notification title"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                  />
                  <textarea
                    rows={3}
                    value={ntfBody}
                    onChange={(e) => setNtfBody(e.target.value)}
                    placeholder="Message..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!ntfUid || !ntfTitle.trim()) return;
                      try {
                        await createNotification({
                          recipientUid: ntfUid,
                          recipientRole: 'customer',
                          title: ntfTitle,
                          body: ntfBody,
                          category: 'announcement',
                        });
                        setNtfTitle('');
                        setNtfBody('');
                        setBanner({ type: 'ok', text: 'Notification sent.' });
                      } catch (err) {
                        setBanner({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Unable to send notification.',
                        });
                      }
                    }}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                  >
                    Send Notification
                  </button>
                </div>
              )}

              {/* TEAM MANAGEMENT */}
              {mod === 'team' && (
                <div className="space-y-6 max-w-4xl">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                    <h2 className="text-base font-bold">Add / Update Team Staff Account</h2>
                    <p className="text-xs text-slate-500">
                      Select an existing registered user UID or enter their Firebase UID to assign a staff role.
                    </p>
                    <div className="grid sm:grid-cols-4 gap-2 text-xs">
                      <select
                        value={stfUid}
                        onChange={(e) => {
                          const u = users.find((x) => x.uid === e.target.value);
                          setStfUid(e.target.value);
                          if (u) {
                            setStfEmail(u.email);
                            setStfName(u.displayName);
                          }
                        }}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        <option value="">Pick user...</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>{u.displayName} ({u.email})</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={stfName}
                        onChange={(e) => setStfName(e.target.value)}
                        placeholder="Staff name"
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <select
                        value={stfRole}
                        onChange={(e) => setStfRole(e.target.value as StaffRole)}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        {(['Super Admin', 'Admin', 'Manager', 'Service Staff', 'Support Staff'] as StaffRole[]).map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!stfUid || !stfEmail) return;
                          try {
                            await adminSaveStaff({
                              uid: stfUid,
                              email: stfEmail,
                              name: stfName || stfEmail,
                              role: stfRole,
                              permissions: STAFF_ROLE_PERMISSIONS[stfRole],
                              status: 'active',
                            });
                            await logAudit({
                              actorUid,
                              actorEmail,
                              actorRole: roleLabel,
                              action: 'ASSIGN_STAFF_ROLE',
                              targetCollection: 'staff',
                              targetId: stfUid,
                              summary: `Assigned ${stfRole} to ${stfEmail}`,
                            });
                            setBanner({ type: 'ok', text: `Saved ${stfRole} role for ${stfEmail}.` });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to save staff role.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold"
                      >
                        Save Staff Role
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                    <h3 className="text-base font-bold">Active Admins &amp; Staff</h3>
                    {adminList.map((a) => (
                      <div key={a.uid} className="text-xs flex justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                        <span>{a.name} ({a.email})</span>
                        <span className="font-semibold text-cyan-500">{a.role} · {a.status}</span>
                      </div>
                    ))}
                    {staffList.map((s) => (
                      <div key={s.uid} className="text-xs flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                        <span>{s.name} ({s.email})</span>
                        <div className="flex items-center gap-3">
                          <span className="font-semibold">{s.role} · {s.status}</span>
                          {s.uid !== actorUid && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const nextStatus = s.status === 'active' ? 'inactive' : 'active';
                                  await adminSaveStaff({ ...s, status: nextStatus });
                                  await logAudit({
                                    actorUid,
                                    actorEmail,
                                    actorRole: roleLabel,
                                    action: 'TOGGLE_STAFF_STATUS',
                                    targetCollection: 'staff',
                                    targetId: s.uid,
                                    summary: `Set staff ${s.email} (${s.role}) status to ${nextStatus}`,
                                  });
                                  await loadWorkspace();
                                } catch (err) {
                                  setBanner({
                                    type: 'err',
                                    text: err instanceof Error ? err.message : 'Unable to update staff status.',
                                  });
                                }
                              }}
                              className="text-blue-600 dark:text-cyan-400 font-semibold"
                            >
                              {s.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* WEBSITE SETTINGS */}
              {mod === 'settings' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-5 max-w-4xl">
                  <h2 className="text-lg font-bold">Website, Branding &amp; Public CMS Settings</h2>
                  <div className="grid sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="text-slate-500 font-semibold">Website Name</label>
                      <input
                        type="text"
                        value={siteForm.siteName}
                        onChange={(e) => setSiteForm({ ...siteForm, siteName: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 font-semibold">Tagline</label>
                      <input
                        type="text"
                        value={siteForm.tagline || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, tagline: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 font-semibold">Contact Email</label>
                      <input
                        type="email"
                        value={siteForm.contactEmail || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, contactEmail: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 font-semibold">Support Phone &amp; WhatsApp</label>
                      <input
                        type="text"
                        value={siteForm.supportPhone || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, supportPhone: e.target.value, whatsappNumber: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 font-semibold">Currency</label>
                      <input
                        type="text"
                        value={siteForm.currency}
                        onChange={(e) => setSiteForm({ ...siteForm, currency: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 font-semibold">Tax / GST (%)</label>
                      <input
                        type="number"
                        value={siteForm.taxPercent}
                        onChange={(e) => setSiteForm({ ...siteForm, taxPercent: Number(e.target.value) })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                  </div>
                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="text-slate-500 font-semibold">Hero Headline</label>
                      <input
                        type="text"
                        value={siteForm.heroTitle || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, heroTitle: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 font-semibold">Hero Subtitle</label>
                      <textarea
                        rows={2}
                        value={siteForm.heroSubtitle || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, heroSubtitle: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 font-semibold">About Us Content</label>
                      <textarea
                        rows={3}
                        value={siteForm.aboutContent || ''}
                        onChange={(e) => setSiteForm({ ...siteForm, aboutContent: e.target.value })}
                        className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={Boolean(siteForm.allowManualPayment)}
                        onChange={(e) => setSiteForm({ ...siteForm, allowManualPayment: e.target.checked })}
                      />
                      <span>Allow Admin-Controlled Manual Payment Verification</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await saveSiteSettings(siteForm);
                        await logAudit({
                          actorUid,
                          actorEmail,
                          actorRole: roleLabel,
                          action: 'UPDATE_SITE_SETTINGS',
                          targetCollection: 'settings',
                          targetId: 'site',
                          summary: 'Updated website branding, tax, and public copy.',
                        });
                        await onReloadCatalog();
                        setBanner({ type: 'ok', text: 'Website settings saved.' });
                      } catch (err) {
                        setBanner({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Unable to save website settings.',
                        });
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                  >
                    Save Website Settings
                  </button>
                </div>
              )}

              {/* BACKUPS, POSTGRESQL SYNC & NETLIFY ZIP DEPLOYMENT */}
              {mod === 'backups' && (
                <div className="space-y-6">
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-2">
                      <p className="text-xs text-slate-500">PostgreSQL Persistence</p>
                      <p className={`text-lg font-extrabold ${pgStats?.configured ? 'text-emerald-500' : 'text-amber-500'}`}>
                        {pgStats?.configured ? 'Connected (Permanent)' : 'Not Configured'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {pgStats?.configured
                          ? 'Cloud SQL / PostgreSQL active across redeployments and exports.'
                          : 'Set SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME on Netlify or Node.'}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-2">
                      <p className="text-xs text-slate-500">Stored PostgreSQL Records</p>
                      <p className="text-lg font-extrabold font-mono tabular-nums">
                        {Object.values(pgStats?.counts || {}).reduce((a, b) => a + b, 0)} Rows
                      </p>
                      <p className="text-xs text-slate-500">
                        Backups saved: {pgStats?.backups?.length || 0} (auto-snapshot runs every 24h)
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-2">
                      <p className="text-xs text-slate-500">Production Source ZIP</p>
                      <p className="text-lg font-extrabold text-blue-600 dark:text-cyan-400">Secret-Free Export</p>
                      <p className="text-xs text-slate-500">
                        Includes Netlify Functions, Drizzle migrations &amp; docs without .env secrets.
                      </p>
                    </div>
                  </div>

                  {/* Mobile-Friendly Action Buttons */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <h2 className="text-base font-bold">Database Sync, Snapshots &amp; ZIP Export</h2>
                    <div className="grid sm:grid-cols-3 gap-3 text-xs">
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={async () => {
                          setBackupBusy(true);
                          try {
                            const snapshot = await adminFetchFullExportSnapshot();
                            const res = await adminSyncAllToPostgres(snapshot);
                            setBanner({
                              type: res.synced ? 'ok' : 'err',
                              text: res.synced
                                ? `Mirrored ${res.syncedCount || 0} Firestore records safely to PostgreSQL${res.automatedBackupId ? ` (24h backup ${res.automatedBackupId} created)` : ''}.`
                                : res.error || 'Sync failed.',
                            });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to sync to PostgreSQL.',
                            });
                          } finally {
                            setBackupBusy(false);
                          }
                        }}
                        className="px-4 py-3 rounded-xl bg-blue-600 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-4 h-4 ${backupBusy ? 'animate-spin' : ''}`} />
                        <span>Sync Firestore to PostgreSQL</span>
                      </button>

                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={async () => {
                          setBackupBusy(true);
                          try {
                            const res = await adminCreatePostgresBackup();
                            setBanner({
                              type: res.backupId ? 'ok' : 'err',
                              text: res.backupId
                                ? `Created backup ${res.backupId} (${res.recordCount} records, SHA-256 verified).`
                                : res.error || 'Backup creation failed.',
                            });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Backup creation failed.',
                            });
                          } finally {
                            setBackupBusy(false);
                          }
                        }}
                        className="px-4 py-3 rounded-xl bg-emerald-600 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        <Database className="w-4 h-4" />
                        <span>Create Snapshot Now</span>
                      </button>

                      <button
                        type="button"
                        disabled={zipBusy}
                        onClick={async () => {
                          setZipBusy(true);
                          try {
                            await adminDownloadProjectZip();
                            setBanner({
                              type: 'ok',
                              text: 'Downloaded secret-free nexscan-pro-production.zip.',
                            });
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'ZIP download failed.',
                            });
                          } finally {
                            setZipBusy(false);
                          }
                        }}
                        className="px-4 py-3 rounded-xl border border-blue-600 text-blue-600 dark:text-cyan-400 font-semibold flex items-center justify-center gap-2 hover:bg-blue-600/10 disabled:opacity-60"
                      >
                        <Download className="w-4 h-4" />
                        <span>{zipBusy ? 'Building ZIP...' : 'Download Production ZIP'}</span>
                      </button>
                    </div>

                    {pgStats?.counts && Object.keys(pgStats.counts).length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2">
                        {Object.entries(pgStats.counts).map(([tbl, cnt]) => (
                          <div key={tbl} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                            <p className="text-slate-500 capitalize truncate">{tbl}</p>
                            <p className="font-mono font-bold text-sm mt-0.5">{cnt}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Saved Backups + Merge Restore */}
                  <div className="grid lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <h3 className="text-base font-bold">Saved PostgreSQL Backup Snapshots</h3>
                      {!pgStats?.backups || pgStats.backups.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No snapshots stored yet. Click "Create Snapshot Now" after syncing Firestore records.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {pgStats.backups.map((b) => (
                            <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-mono font-bold">{b.id}</p>
                                <p className="text-slate-500">
                                  {b.triggerType.toUpperCase()} · {b.recordCount} records · {formatDateTime(b.createdAt)}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminDownloadPostgresBackup(b.id);
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Download failed.',
                                    });
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>JSON</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-5 space-y-6">
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                        <div className="flex items-center gap-2">
                          <Upload className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                          <h3 className="text-base font-bold">Non-Destructive Restore (Merge)</h3>
                        </div>
                        <p className="text-xs text-slate-500">
                          Upload a previously downloaded backup JSON file. Existing production records are preserved via safe upsert merge (SHA-256 verified).
                        </p>
                        <input
                          type="file"
                          accept="application/json,.json"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const text = await file.text();
                              const parsed = JSON.parse(text) as unknown;
                              const res = await adminRestorePostgresBackup(parsed);
                              setBanner({
                                type: res.restored ? 'ok' : 'err',
                                text: res.restored
                                  ? `Restored & merged ${res.syncedCount || 0} records into PostgreSQL without deleting existing rows.`
                                  : res.error || 'Restore failed.',
                              });
                              await loadWorkspace();
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Invalid backup JSON file.',
                              });
                            }
                          }}
                          className="block w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-blue-600 file:text-white file:font-semibold"
                        />
                      </div>

                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3 text-xs">
                        <h3 className="text-base font-bold">Netlify &amp; Custom Domain URLs</h3>
                        <p className="text-slate-500">
                          Configure this webhook URL in your Razorpay Dashboard whenever you connect a custom domain:
                        </p>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#030712] border border-slate-200 dark:border-slate-800 font-mono truncate">
                            {intStatus?.urls?.webhookUrl ||
                              (typeof window !== 'undefined' ? `${window.location.origin}/api/razorpay/webhook` : '/api/razorpay/webhook')}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              const target =
                                intStatus?.urls?.webhookUrl ||
                                (typeof window !== 'undefined'
                                  ? `${window.location.origin}/api/razorpay/webhook`
                                  : '');
                              if (target && navigator.clipboard) {
                                navigator.clipboard.writeText(target).catch(() => {});
                                setBanner({ type: 'ok', text: 'Webhook URL copied to clipboard.' });
                              }
                            }}
                            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700"
                            aria-label="Copy webhook URL"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="text-slate-500">
                          After connecting a custom domain on Netlify, also add that domain to Firebase Console → Authentication → Settings → Authorized domains.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* SECURITY SETTINGS (First-Admin PIN Setup & Verification) */}
              {mod === 'security' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 max-w-xl">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-blue-600 dark:text-cyan-400" />
                    <h2 className="text-lg font-bold">Owner &amp; Admin Security Setup</h2>
                  </div>
                  <p className="text-xs text-slate-500">
                    There is no public default admin password. Only verified administrators authorized in Firebase Auth &amp; Firestore can access this workspace. Configure an optional server-side scrypt security PIN (or set `ADMIN_PASSCODE` in server secrets) for secondary verification.
                  </p>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <p>Server PIN Configured: <span className="font-semibold">{secStatus?.pinConfigured ? 'Yes' : 'Not Configured'}</span></p>
                    <p>Session Verified: <span className="font-semibold">{pinVerified ? 'Verified' : 'Not Verified'}</span></p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="Enter 6+ character Admin Security PIN"
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                    {!secStatus?.pinConfigured ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await setupAdminPin(pinInput);
                            setPinInput('');
                            setBanner({
                              type: res.configured ? 'ok' : 'err',
                              text: res.configured ? 'Admin security PIN configured on server.' : res.error || 'Setup failed.',
                            });
                            await loadWorkspace();
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to setup Admin PIN.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                      >
                        Claim &amp; Set PIN
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await verifyAdminPin(pinInput);
                            setPinInput('');
                            setPinVerified(res.verified);
                            setBanner({
                              type: res.verified ? 'ok' : 'err',
                              text: res.verified ? 'Admin PIN verified.' : res.error || 'Invalid PIN.',
                            });
                          } catch (err) {
                            setBanner({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Unable to verify Admin PIN.',
                            });
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                      >
                        Verify PIN
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* AUDIT LOGS */}
              {mod === 'audit_logs' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 overflow-x-auto">
                  <h2 className="text-lg font-bold">Immutable Security Audit Logs ({auditLogs.length})</h2>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Timestamp</th>
                        <th className="py-2 pr-4">Actor</th>
                        <th className="py-2 pr-4">Action</th>
                        <th className="py-2 pr-4">Target</th>
                        <th className="py-2">Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2.5 pr-4">{formatDateTime(log.createdAt)}</td>
                          <td className="py-2.5 pr-4">{log.actorEmail} ({log.actorRole})</td>
                          <td className="py-2.5 pr-4 font-mono">{log.action}</td>
                          <td className="py-2.5 pr-4 font-mono">{log.targetCollection}/{log.targetId}</td>
                          <td className="py-2.5">{log.summary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
