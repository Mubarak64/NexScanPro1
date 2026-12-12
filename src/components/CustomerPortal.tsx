import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Briefcase,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileUp,
  FolderKanban,
  HelpCircle,
  Home,
  Layers,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShoppingBag,
  Sparkles,
  Sun,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import {
  RazorpayCheckoutModal,
  type CheckoutCompletion,
  type CheckoutPayload,
} from './RazorpayCheckoutModal';
import { formatDateTime, formatInr, makeId } from '../lib/firebase';
import {
  activateMembershipWithPayment,
  cancelCustomerMembership,
  customerApproveSocialItem,
  customerCloseTicket,
  customerConfirmOrderComplete,
  customerConfirmProjectComplete,
  customerPayProjectQuotation,
  customerPayQuotedOrder,
  customerRequestOrderRevision,
  customerRequestProjectRevision,
  fetchCustomerLedger,
  fetchCustomerMemberships,
  fetchCustomerMessages,
  fetchCustomerOrders,
  fetchCustomerProjects,
  fetchCustomerRefunds,
  fetchCustomerSocialRequests,
  fetchCustomerTickets,
  fetchCustomerTransactions,
  fetchCustomerWallet,
  fetchFilesForContext,
  fetchUserNotifications,
  markNotificationRead,
  registerExternalFileLink,
  sendThreadMessage,
  submitRefundRequest,
  submitServiceOrder,
  submitServiceReview,
  submitSocialRequest,
  submitSupportTicket,
  submitWebAppProject,
  updateCustomerProfile,
  uploadAttachment,
} from '../lib/store';
import type {
  CreditLedgerEntry,
  CreditWallet,
  FileAsset,
  Membership,
  MembershipPlan,
  Message,
  Notification,
  RefundRequest,
  ServiceCategory,
  ServiceItem,
  ServiceOrder,
  SiteSettings,
  SocialRequest,
  SupportTicket,
  Transaction,
  WebAppProject,
} from '../types/domain';

export type CustomerTab =
  | 'overview'
  | 'membership'
  | 'services'
  | 'orders'
  | 'projects'
  | 'social'
  | 'wallet'
  | 'support'
  | 'notifications'
  | 'profile';

const ORDER_STEPS = [
  'Submitted',
  'Under Review',
  'Confirmed',
  'In Progress',
  'Completed',
];

function isSafeHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function CustomerPortal({
  settings,
  plans,
  categories,
  services,
  theme,
  toggleTheme,
  initialTab = 'overview',
  preselectedPlan,
  preselectedService,
  onClearPreselection,
  onGoPublic,
  onGoAdmin,
}: {
  settings: SiteSettings;
  plans: MembershipPlan[];
  categories: ServiceCategory[];
  services: ServiceItem[];
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  initialTab?: CustomerTab;
  preselectedPlan?: MembershipPlan | null;
  preselectedService?: ServiceItem | null;
  onClearPreselection: () => void;
  onGoPublic: () => void;
  onGoAdmin?: () => void;
}) {
  const {
    firebaseUser,
    userProfile,
    wallet: initialWallet,
    isStaff,
    sendVerificationEmail,
    refreshUserState,
    logout,
  } = useAuth();

  const uid = firebaseUser?.uid || '';
  const [tab, setTab] = useState<CustomerTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Customer datasets
  const [wallet, setWallet] = useState<CreditWallet>(
    initialWallet || { userId: uid, availableCredits: 0, usedCredits: 0, totalEarnedCredits: 0 }
  );
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [projects, setProjects] = useState<WebAppProject[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [socialRequests, setSocialRequests] = useState<SocialRequest[]>([]);
  const [refunds, setRefunds] = useState<RefundRequest[]>([]);

  // Checkout Modal State
  const [checkoutState, setCheckoutState] = useState<{
    payload: CheckoutPayload;
    onComplete: (res: CheckoutCompletion) => Promise<void>;
  } | null>(null);

  // Order Request Drawer/Form State
  const [orderingService, setOrderingService] = useState<ServiceItem | null>(preselectedService || null);
  const [orderRequirements, setOrderRequirements] = useState('');
  const [orderRefLinks, setOrderRefLinks] = useState('');
  const [orderPaymentChoice, setOrderPaymentChoice] = useState<'credits' | 'razorpay' | 'pending'>('credits');
  const [orderNonce, setOrderNonce] = useState(() => makeId('nonce'));
  const [orderFiles, setOrderFiles] = useState<FileAsset[]>([]);
  const [externalFileUrl, setExternalFileUrl] = useState('');
  const [externalFileName, setExternalFileName] = useState('');

  // Selected Order Detail / Revision / Review
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<ServiceOrder | null>(null);
  const [selectedOrderFiles, setSelectedOrderFiles] = useState<FileAsset[]>([]);
  const [revisionNote, setRevisionNote] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  // Project Brief Form State
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [projTitle, setProjTitle] = useState('');
  const [projType, setProjType] = useState('Business Website');
  const [projDesc, setProjDesc] = useState('');
  const [projBudget, setProjBudget] = useState('₹10,000 - ₹25,000');
  const [projLinks, setProjLinks] = useState('');
  const [projRevisionNotes, setProjRevisionNotes] = useState<Record<string, string>>({});
  const [projFilesMap, setProjFilesMap] = useState<Record<string, FileAsset[]>>({});

  // Social Request Form State
  const [socPlatform, setSocPlatform] = useState<SocialRequest['platform']>('Instagram');
  const [socType, setSocType] = useState<SocialRequest['requestType']>('Post Design');
  const [socTitle, setSocTitle] = useState('');
  const [socBrief, setSocBrief] = useState('');
  const [socDate, setSocDate] = useState('');

  // Support Ticket Form & Active Thread
  const [showTicketForm, setShowTicketForm] = useState(false);
  const [tktCategory, setTktCategory] = useState('Order Support');
  const [tktPriority, setTktPriority] = useState<SupportTicket['priority']>('Medium');
  const [tktSubject, setTktSubject] = useState('');
  const [tktDesc, setTktDesc] = useState('');
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [replyText, setReplyText] = useState('');

  // Refund & Receipt Modals
  const [receiptTxn, setReceiptTxn] = useState<Transaction | null>(null);
  const [refundTxn, setRefundTxn] = useState<Transaction | null>(null);
  const [refundReason, setRefundReason] = useState('');

  // Profile Form State
  const [profName, setProfName] = useState(userProfile?.displayName || '');
  const [profPhone, setProfPhone] = useState(userProfile?.phone || '');
  const [profPhoto, setProfPhoto] = useState(userProfile?.photoURL || '');
  const [profCompany, setProfCompany] = useState(userProfile?.companyName || '');
  const [profWhatsapp, setProfWhatsapp] = useState(Boolean(userProfile?.whatsappConsent));
  const [profIg, setProfIg] = useState(userProfile?.instagramHandle || '');
  const [profLi, setProfLi] = useState(userProfile?.linkedinUrl || '');
  const [profYt, setProfYt] = useState(userProfile?.youtubeChannel || '');
  const [profWeb, setProfWeb] = useState(userProfile?.websiteUrl || '');

  // Marketplace Filters
  const [svcCatFilter, setSvcCatFilter] = useState('all');
  const [svcSearch, setSvcSearch] = useState('');

  useEffect(() => {
    if (userProfile) {
      setProfName(userProfile.displayName || '');
      setProfPhone(userProfile.phone || '');
      setProfPhoto(userProfile.photoURL || '');
      setProfCompany(userProfile.companyName || '');
      setProfWhatsapp(Boolean(userProfile.whatsappConsent));
      setProfIg(userProfile.instagramHandle || '');
      setProfLi(userProfile.linkedinUrl || '');
      setProfYt(userProfile.youtubeChannel || '');
      setProfWeb(userProfile.websiteUrl || '');
    }
  }, [userProfile]);

  const loadAll = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    try {
      const [w, m, o, p, tx, led, tkt, msg, ntf, soc, ref] = await Promise.all([
        fetchCustomerWallet(uid),
        fetchCustomerMemberships(uid),
        fetchCustomerOrders(uid),
        fetchCustomerProjects(uid),
        fetchCustomerTransactions(uid),
        fetchCustomerLedger(uid),
        fetchCustomerTickets(uid),
        fetchCustomerMessages(uid),
        fetchUserNotifications(uid),
        fetchCustomerSocialRequests(uid),
        fetchCustomerRefunds(uid),
      ]);
      setWallet(w);
      setMemberships(m);
      setOrders(o);
      setProjects(p);
      setTransactions(tx);
      setLedger(led);
      setTickets(tkt);
      setMessages(msg);
      setNotifications(ntf);
      setSocialRequests(soc);
      setRefunds(ref);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load dashboard data.',
      });
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Handle preselected Plan or Service from public site
  useEffect(() => {
    if (preselectedPlan && firebaseUser) {
      openPlanCheckout(preselectedPlan, 'purchase');
      onClearPreselection();
    } else if (preselectedService && firebaseUser) {
      setOrderingService(preselectedService);
      setTab('services');
      setOrderPaymentChoice(preselectedService.creditCost > 0 ? 'credits' : 'pending');
      onClearPreselection();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedPlan, preselectedService, firebaseUser]);

  const activeMembership = memberships.find((m) => m.status === 'active') || null;
  const unreadCount = notifications.filter((n) => !n.read).length;
  const isSuspended = userProfile?.status === 'suspended';

  useEffect(() => {
    if (!uid || !selectedOrder) {
      setSelectedOrderFiles([]);
      return;
    }
    const keys = [selectedOrder.id, selectedOrder.requestNonce].filter(Boolean) as string[];
    Promise.all(keys.map((k) => fetchFilesForContext(uid, k)))
      .then((groups) => {
        const merged = Array.from(new Map(groups.flat().map((f) => [f.id, f])).values());
        setSelectedOrderFiles(merged);
      })
      .catch(() => setSelectedOrderFiles([]));
  }, [uid, selectedOrder]);

  const openPlanCheckout = (
    plan: MembershipPlan,
    actionType: 'purchase' | 'upgrade' | 'downgrade' | 'renewal'
  ) => {
    if (!firebaseUser) return;
    if (isSuspended) {
      setBanner({ type: 'err', text: 'Your account is suspended. Contact support before purchasing or renewing a plan.' });
      return;
    }
    setCheckoutState({
      payload: {
        title: `${plan.name} Membership (${actionType})`,
        subtitle: `${plan.creditsIncluded} credits · ${plan.durationDays} days`,
        purpose: 'membership',
        referenceId: plan.id,
        baseAmountInr: plan.priceInr,
        planId: plan.id,
        userEmail: firebaseUser.email || '',
        userName: userProfile?.displayName || firebaseUser.displayName || 'Member',
        userPhone: userProfile?.phone || '',
      },
      onComplete: async (res) => {
        if (res.gateway === 'credits') return;
        const result = await activateMembershipWithPayment({
          userId: uid,
          userEmail: firebaseUser.email || '',
          userName: userProfile?.displayName || firebaseUser.displayName || 'Member',
          plan,
          actionType,
          amountPaidInr: res.amountPaidInr,
          discountInr: res.discountInr,
          coupon: res.coupon,
          gateway: res.gateway,
          razorpayOrderId: res.razorpayOrderId,
          razorpayPaymentId: res.razorpayPaymentId,
          verificationToken: res.verificationToken,
        });
        setCheckoutState(null);
        setBanner({
          type: 'ok',
          text: result.pendingManual
            ? 'Manual payment reference submitted. Your membership activates after admin verification.'
            : `${plan.name} membership is now active and ${plan.creditsIncluded} credits were added to your wallet.`,
        });
        await loadAll();
        setTab('membership');
      },
    });
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderingService || !firebaseUser || submittingOrder) return;
    if (isSuspended) {
      setBanner({ type: 'err', text: 'Account suspended: new orders are blocked until your account is reactivated.' });
      return;
    }
    if (!orderRequirements.trim()) {
      setBanner({ type: 'err', text: 'Please fill in your service requirements.' });
      return;
    }

    if (orderPaymentChoice === 'razorpay') {
      setCheckoutState({
        payload: {
          title: orderingService.name,
          subtitle: `${orderingService.categoryName} · ${orderingService.deliveryDays}d delivery`,
          purpose: 'order',
          referenceId: orderingService.id,
          baseAmountInr: orderingService.priceInr,
          userEmail: firebaseUser.email || '',
          userName: userProfile?.displayName || 'Member',
          userPhone: userProfile?.phone || '',
          allowCredits: orderingService.creditCost > 0,
          creditCost: orderingService.creditCost,
          availableCredits: wallet.availableCredits,
        },
        onComplete: async (res) => {
          const created = await submitServiceOrder({
            userId: uid,
            userName: userProfile?.displayName || 'Member',
            userEmail: firebaseUser.email || '',
            service: orderingService,
            requirements: orderRequirements,
            referenceLinks: orderRefLinks,
            paymentMethod: res.gateway,
            requestNonce: orderNonce,
            amountPaidInr: res.amountPaidInr,
            razorpayOrderId: res.razorpayOrderId,
            razorpayPaymentId: res.razorpayPaymentId,
            verificationToken: res.verificationToken,
          });
          setCheckoutState(null);
          setOrderingService(null);
          setOrderRequirements('');
          setOrderRefLinks('');
          setOrderFiles([]);
          setOrderNonce(makeId('nonce'));
          setBanner({
            type: 'ok',
            text: `Order ${created.orderNumber} submitted successfully.`,
          });
          await loadAll();
          setTab('orders');
        },
      });
      return;
    }

    setSubmittingOrder(true);
    try {
      const created = await submitServiceOrder({
        userId: uid,
        userName: userProfile?.displayName || 'Member',
        userEmail: firebaseUser.email || '',
        service: orderingService,
        requirements: orderRequirements,
        referenceLinks: orderRefLinks,
        paymentMethod: orderPaymentChoice,
        requestNonce: orderNonce,
      });
      setOrderingService(null);
      setOrderRequirements('');
      setOrderRefLinks('');
      setOrderFiles([]);
      setOrderNonce(makeId('nonce'));
      setBanner({
        type: 'ok',
        text: `Order ${created.orderNumber} created.`,
      });
      await loadAll();
      setTab('orders');
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit order.',
      });
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleFileAttach = async (
    file: File,
    contextType: FileAsset['contextType'],
    contextId: string
  ) => {
    try {
      const asset = await uploadAttachment({ ownerId: uid, contextType, contextId, file });
      setOrderFiles((prev) => [...prev, asset]);
      setBanner({ type: 'ok', text: `Uploaded ${asset.fileName}` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    }
  };

  const handleAttachExternalLink = async (
    contextType: FileAsset['contextType'],
    contextId: string
  ) => {
    if (!externalFileUrl.trim()) return;
    try {
      const asset = await registerExternalFileLink({
        ownerId: uid,
        contextType,
        contextId,
        fileName: externalFileName || 'Reference File Link',
        url: externalFileUrl.trim(),
      });
      setOrderFiles((prev) => [...prev, asset]);
      setExternalFileUrl('');
      setExternalFileName('');
      setBanner({ type: 'ok', text: 'Reference file link attached.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Invalid attachment URL.',
      });
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !projTitle.trim() || !projDesc.trim()) return;
    if (isSuspended) {
      setBanner({ type: 'err', text: 'Account suspended: project submissions are disabled.' });
      return;
    }
    try {
      const created = await submitWebAppProject({
        userId: uid,
        userName: userProfile?.displayName || 'Member',
        userEmail: firebaseUser.email || '',
        title: projTitle,
        projectType: projType,
        description: projDesc,
        budgetRange: projBudget,
        referenceLinks: projLinks,
      });
      setShowProjectForm(false);
      setProjTitle('');
      setProjDesc('');
      setProjLinks('');
      setBanner({ type: 'ok', text: `Project ${created.projectNumber} submitted for quotation.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create project.' });
    }
  };

  const handleSubmitSocial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!socTitle.trim() || !socBrief.trim()) return;
    if (isSuspended) {
      setBanner({ type: 'err', text: 'Account suspended: new social content requests are disabled.' });
      return;
    }
    try {
      await submitSocialRequest({
        userId: uid,
        userName: userProfile?.displayName || 'Member',
        platform: socPlatform,
        requestType: socType,
        title: socTitle,
        brief: socBrief,
        scheduledDate: socDate,
      });
      setSocTitle('');
      setSocBrief('');
      setSocDate('');
      setBanner({ type: 'ok', text: 'Social media content request submitted.' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to submit request.' });
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !tktSubject.trim() || !tktDesc.trim()) return;
    try {
      const res = await submitSupportTicket({
        userId: uid,
        userName: userProfile?.displayName || 'Member',
        userEmail: firebaseUser.email || '',
        category: tktCategory,
        subject: tktSubject,
        description: tktDesc,
        priority: tktPriority,
      });
      setShowTicketForm(false);
      setTktSubject('');
      setTktDesc('');
      setBanner({ type: 'ok', text: `Support ticket ${res.ticketNumber} opened.` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to open ticket.' });
    }
  };

  const handleSendTicketReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    try {
      await sendThreadMessage({
        threadType: 'ticket',
        threadId: selectedTicket.id,
        userId: uid,
        senderUid: uid,
        senderName: userProfile?.displayName || 'Customer',
        senderRole: 'customer',
        body: replyText.trim(),
        channel: 'portal',
      });
      setReplyText('');
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to send reply.' });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateCustomerProfile(uid, {
        displayName: profName,
        phone: profPhone,
        photoURL: profPhoto,
        companyName: profCompany,
        whatsappConsent: profWhatsapp,
        instagramHandle: profIg,
        linkedinUrl: profLi,
        youtubeChannel: profYt,
        websiteUrl: profWeb,
      });
      await refreshUserState();
      setBanner({ type: 'ok', text: 'Profile and preferences updated.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save profile.' });
    }
  };

  const navItems: { id: CustomerTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <Home className="w-4 h-4" /> },
    { id: 'membership', label: 'My Membership', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'services', label: 'Browse Services', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'orders', label: 'My Orders', icon: <Layers className="w-4 h-4" /> },
    { id: 'projects', label: 'Web & App Projects', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'social', label: 'Social Media', icon: <Calendar className="w-4 h-4" /> },
    { id: 'wallet', label: 'Credit Wallet', icon: <Wallet className="w-4 h-4" /> },
    { id: 'support', label: 'Support & CRM', icon: <HelpCircle className="w-4 h-4" /> },
    { id: 'notifications', label: `Notifications${unreadCount ? ` (${unreadCount})` : ''}`, icon: <Bell className="w-4 h-4" /> },
    { id: 'profile', label: 'Profile & Settings', icon: <UserIcon className="w-4 h-4" /> },
  ];

  const activeProjectsCount = projects.filter((p) => !['Completed', 'Cancelled'].includes(p.status)).length;
  const pendingOrdersCount = orders.filter((o) => ['Submitted', 'Under Review', 'Quotation Sent', 'Awaiting Payment'].includes(o.status)).length;
  const completedOrdersCount = orders.filter((o) => o.status === 'Completed').length;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#030712] dark:text-[#F9FAFB] pb-20 md:pb-0">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#080F23] shrink-0">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onGoPublic}
            className="font-bold text-sm tracking-tight truncate text-left"
          >
            {settings.siteName}
          </button>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                tab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          {isStaff && onGoAdmin && (
            <button
              type="button"
              onClick={onGoAdmin}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-cyan-500/40 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10"
            >
              <Shield className="w-4 h-4" />
              <span>Admin Workspace</span>
            </button>
          )}
          <button
            type="button"
            onClick={onGoPublic}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Public Website</span>
          </button>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium text-red-500 hover:bg-red-500/10"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-14 md:h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#030712]/90 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="md:hidden font-bold text-sm truncate">{settings.siteName}</span>
            <span className="hidden md:inline text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">
              {navItems.find((n) => n.id === tab)?.label}
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTab('wallet')}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-mono font-semibold tabular-nums hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {wallet.availableCredits} CR
            </button>
            <button
              type="button"
              onClick={() => setTab('notifications')}
              aria-label="Notifications"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 relative"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 text-[10px] font-mono bg-blue-600 text-white rounded-full px-1.5">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {isStaff && onGoAdmin && (
              <button
                type="button"
                onClick={onGoAdmin}
                className="md:hidden px-3 py-1.5 rounded-lg bg-cyan-600 text-white text-xs font-semibold whitespace-nowrap"
              >
                Admin
              </button>
            )}
          </div>
        </header>

        {/* Mobile Secondary Tab Switcher (All 10 Portal Sections accessible on mobile) */}
        <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#080F23] px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                tab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/70'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Main Scroll Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {isSuspended && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-700 dark:text-red-300">
              <p className="font-semibold">Account Suspended</p>
              <p>New orders, project submissions, and membership purchases are disabled. Please open a support ticket if you believe this is an error.</p>
            </div>
          )}

          {/* Email Verification Banner */}
          {firebaseUser && !firebaseUser.emailVerified && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-amber-800 dark:text-amber-200">
                <p className="font-semibold">Verify your email address</p>
                <p>Check {firebaseUser.email} for a verification link to unlock full account security.</p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await sendVerificationEmail();
                      setBanner({ type: 'ok', text: 'Verification email sent.' });
                    } catch (err) {
                      setBanner({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Unable to send verification email.',
                      });
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                >
                  Resend Email
                </button>
                <button
                  type="button"
                  onClick={refreshUserState}
                  className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-xs font-semibold"
                >
                  I Verified
                </button>
              </div>
            </div>
          )}

          {banner && (
            <div
              className={`rounded-xl border p-3.5 text-xs flex items-center justify-between gap-4 ${
                banner.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300'
              }`}
            >
              <span>{banner.text}</span>
              <button type="button" onClick={() => setBanner(null)} className="font-semibold">
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {/* TAB: OVERVIEW */}
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="space-y-1">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Account Status: {userProfile?.status || 'active'} ·{' '}
                        {activeMembership ? `${activeMembership.planName} Plan` : 'No Active Membership'}
                      </p>
                      <h1 className="text-2xl font-bold tracking-tight">
                        Welcome back, {userProfile?.displayName || firebaseUser?.displayName || 'Member'}
                      </h1>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {activeMembership
                          ? `Membership expires ${formatDateTime(activeMembership.expiryDate)}`
                          : 'Activate a membership plan to unlock monthly service credits.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!activeMembership ? (
                        <button
                          type="button"
                          onClick={() => setTab('membership')}
                          className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
                        >
                          Buy Membership
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const currentPlan = plans.find((p) => p.id === activeMembership.planId) || plans[0];
                            if (currentPlan) openPlanCheckout(currentPlan, 'renewal');
                          }}
                          className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
                        >
                          Renew Membership
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTab('services')}
                        className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Explore Services
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const firstSvc = services[0] || null;
                          setOrderingService(firstSvc);
                          setOrderNonce(makeId('nonce'));
                          setOrderFiles([]);
                          setOrderPaymentChoice(firstSvc && firstSvc.creditCost > 0 ? 'credits' : 'pending');
                          setTab('services');
                        }}
                        className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Request a Service
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('projects')}
                        className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        My Projects
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('support')}
                        className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Contact Support
                      </button>
                    </div>
                  </div>

                  {/* KPI Grid */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Available Credits</p>
                      <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-blue-600 dark:text-cyan-400">
                        {wallet.availableCredits} CR
                      </p>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        Total earned: {wallet.totalEarnedCredits} CR
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Used Credits</p>
                      <p className="text-2xl font-bold font-mono tabular-nums mt-1">{wallet.usedCredits} CR</p>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        Remaining: {wallet.availableCredits} CR
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Active Projects</p>
                      <p className="text-2xl font-bold font-mono tabular-nums mt-1">{activeProjectsCount}</p>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        Pending orders: {pendingOrdersCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Completed Services</p>
                      <p className="text-2xl font-bold font-mono tabular-nums mt-1">{completedOrdersCount}</p>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        Open tickets: {tickets.filter((t) => t.status !== 'Closed').length}
                      </p>
                    </div>
                  </div>

                  {/* Recent Orders & Transactions Split */}
                  <div className="grid lg:grid-cols-2 gap-6">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-bold">Recent Orders</h2>
                        <button
                          type="button"
                          onClick={() => setTab('orders')}
                          className="text-xs font-semibold text-blue-600 dark:text-cyan-400"
                        >
                          View all
                        </button>
                      </div>
                      {orders.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4">
                          No orders placed yet. Browse services to submit your first request.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800">
                          {orders.slice(0, 5).map((ord) => (
                            <div key={ord.id} className="py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold truncate">{ord.serviceName}</p>
                                <p className="text-xs text-slate-500 font-mono">
                                  {ord.orderNumber} · {formatDateTime(ord.createdAt)}
                                </p>
                              </div>
                              <span className="text-xs font-medium text-blue-600 dark:text-cyan-400 shrink-0">
                                {ord.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-bold">Recent Transactions</h2>
                        <button
                          type="button"
                          onClick={() => setTab('wallet')}
                          className="text-xs font-semibold text-blue-600 dark:text-cyan-400"
                        >
                          View all
                        </button>
                      </div>
                      {transactions.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4">No payment transactions recorded yet.</p>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800">
                          {transactions.slice(0, 5).map((tx) => (
                            <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold capitalize truncate">
                                  {tx.purpose} · {tx.gateway}
                                </p>
                                <p className="text-xs text-slate-500 font-mono">
                                  {tx.receiptNumber} · {tx.status}
                                </p>
                              </div>
                              <span className="text-sm font-mono font-bold tabular-nums">
                                {formatInr(tx.amountInr)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: MEMBERSHIP */}
              {tab === 'membership' && (
                <div className="space-y-8">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs text-slate-500">Current Membership</p>
                      <h2 className="text-2xl font-bold mt-0.5">
                        {activeMembership ? `${activeMembership.planName} Plan` : 'No Active Membership'}
                      </h2>
                      {activeMembership && (
                        <p className="text-xs text-slate-500 mt-1">
                          Started {formatDateTime(activeMembership.startDate)} · Expires{' '}
                          {formatDateTime(activeMembership.expiryDate)} · Credits granted:{' '}
                          {activeMembership.creditsGranted}
                        </p>
                      )}
                    </div>
                    {activeMembership && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const plan = plans.find((p) => p.id === activeMembership.planId) || plans[0];
                            if (plan) openPlanCheckout(plan, 'renewal');
                          }}
                          className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white"
                        >
                          Renew Plan
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await cancelCustomerMembership(activeMembership.id);
                              setBanner({ type: 'ok', text: 'Membership cancelled.' });
                              await loadAll();
                            } catch (err) {
                              setBanner({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to cancel membership.',
                              });
                            }
                          }}
                          className="px-4 py-2 text-xs font-semibold rounded-lg border border-red-500/40 text-red-500 hover:bg-red-500/10"
                        >
                          Cancel Plan
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-lg font-bold mb-4">Available Plans (Purchase, Upgrade, or Downgrade)</h3>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {plans.map((plan) => {
                        const isCurrent = activeMembership?.planId === plan.id;
                        const actionType = !activeMembership
                          ? 'purchase'
                          : isCurrent
                          ? 'renewal'
                          : plan.priceInr > (activeMembership.pricePaidInr || 0)
                          ? 'upgrade'
                          : 'downgrade';
                        return (
                          <div
                            key={plan.id}
                            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 flex flex-col justify-between space-y-4"
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold">{plan.name}</span>
                                <span className="text-slate-500">{plan.supportPriority}</span>
                              </div>
                              <p className="text-2xl font-extrabold font-mono tabular-nums">
                                {formatInr(plan.priceInr)}
                              </p>
                              <p className="text-xs text-slate-500">{plan.description}</p>
                              <p className="text-xs font-mono text-blue-600 dark:text-cyan-400">
                                {plan.creditsIncluded} Credits · {plan.revisionLimit} Revisions
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => openPlanCheckout(plan, actionType)}
                              className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold capitalize"
                            >
                              {isCurrent ? 'Renew Plan' : `${actionType} to ${plan.name}`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                    <h3 className="text-base font-bold">Membership History</h3>
                    {memberships.length === 0 ? (
                      <p className="text-xs text-slate-500">No membership history yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-4">Plan</th>
                              <th className="py-2 pr-4">Action</th>
                              <th className="py-2 pr-4">Status</th>
                              <th className="py-2 pr-4">Credits</th>
                              <th className="py-2 pr-4">Start</th>
                              <th className="py-2">Expiry</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {memberships.map((m) => (
                              <tr key={m.id}>
                                <td className="py-2.5 pr-4 font-semibold">{m.planName}</td>
                                <td className="py-2.5 pr-4 capitalize">{m.actionType || 'purchase'}</td>
                                <td className="py-2.5 pr-4 capitalize">{m.status}</td>
                                <td className="py-2.5 pr-4 font-mono tabular-nums">{m.creditsGranted}</td>
                                <td className="py-2.5 pr-4">{formatDateTime(m.startDate)}</td>
                                <td className="py-2.5">{formatDateTime(m.expiryDate)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB: SERVICES MARKETPLACE */}
              {tab === 'services' && (
                <div className="space-y-6">
                  {orderingService ? (
                    <form
                      onSubmit={handleSubmitOrder}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-5 max-w-2xl"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs text-slate-500">{orderingService.categoryName}</p>
                          <h2 className="text-xl font-bold">{orderingService.name}</h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOrderingService(null)}
                          className="text-xs text-slate-500 hover:underline"
                        >
                          Back to Catalog
                        </button>
                      </div>

                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {orderingService.description}
                      </p>
                      <div className="text-xs text-slate-500 space-y-1">
                        <p>
                          Price: <span className="font-mono font-semibold">{formatInr(orderingService.priceInr)}</span> · Credits:{' '}
                          <span className="font-mono font-semibold">
                            {orderingService.creditCost > 0 ? `${orderingService.creditCost} CR` : 'Custom Quotation'}
                          </span>{' '}
                          · Est. Delivery: {orderingService.deliveryDays} days · Max Revisions: {orderingService.revisionLimit}
                        </p>
                        {orderingService.requiredInfo && (
                          <p className="text-slate-700 dark:text-slate-200">
                            Required brief: {orderingService.requiredInfo}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2">
                        <label className="text-xs font-semibold">Project Requirements &amp; Brief</label>
                        <textarea
                          required
                          rows={4}
                          value={orderRequirements}
                          onChange={(e) => setOrderRequirements(e.target.value)}
                          placeholder="Describe dimensions, text copy, style direction, and deliverables..."
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>

                      <div className="space-y-2">
                        <label className="text-xs font-semibold">Reference Links (Google Drive, Figma, Brand Assets)</label>
                        <input
                          type="text"
                          value={orderRefLinks}
                          onChange={(e) => setOrderRefLinks(e.target.value)}
                          placeholder="https://..."
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>

                      {/* File Upload / Reference Link Attachment */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                        <p className="text-xs font-semibold">Reference File Attachments</p>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                            <FileUp className="w-4 h-4" />
                            <span>Upload File (Max 10MB)</span>
                            <input
                              type="file"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleFileAttach(f, 'order', orderNonce);
                              }}
                            />
                          </label>
                          <div className="flex flex-1 gap-2 min-w-[240px]">
                            <input
                              type="text"
                              value={externalFileName}
                              onChange={(e) => setExternalFileName(e.target.value)}
                              placeholder="File label"
                              className="w-28 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                            />
                            <input
                              type="url"
                              value={externalFileUrl}
                              onChange={(e) => setExternalFileUrl(e.target.value)}
                              placeholder="Or paste https:// file URL"
                              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                            />
                            <button
                              type="button"
                              onClick={() => handleAttachExternalLink('order', orderNonce)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                        {orderFiles.length > 0 && (
                          <ul className="text-xs space-y-1 text-slate-600 dark:text-slate-300">
                            {orderFiles.map((f) => (
                              <li key={f.id}>Attached: {f.fileName}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="space-y-2">
                        <label className="text-xs font-semibold">Payment Method</label>
                        <div className="grid sm:grid-cols-3 gap-2">
                          {orderingService.creditCost > 0 && (
                            <button
                              type="button"
                              onClick={() => setOrderPaymentChoice('credits')}
                              className={`p-3 rounded-xl border text-left text-xs ${
                                orderPaymentChoice === 'credits'
                                  ? 'border-blue-600 bg-blue-600/10'
                                  : 'border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              <p className="font-semibold">Use Credits</p>
                              <p className="font-mono text-slate-500">
                                {orderingService.creditCost} CR (Bal: {wallet.availableCredits})
                              </p>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setOrderPaymentChoice('razorpay')}
                            className={`p-3 rounded-xl border text-left text-xs ${
                              orderPaymentChoice === 'razorpay'
                                ? 'border-blue-600 bg-blue-600/10'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <p className="font-semibold">Pay INR Checkout</p>
                            <p className="font-mono text-slate-500">{formatInr(orderingService.priceInr)}</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setOrderPaymentChoice('pending')}
                            className={`p-3 rounded-xl border text-left text-xs ${
                              orderPaymentChoice === 'pending'
                                ? 'border-blue-600 bg-blue-600/10'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <p className="font-semibold">Request Quotation First</p>
                            <p className="text-slate-500">Admin reviews &amp; quotes</p>
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submittingOrder || isSuspended}
                        className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold"
                      >
                        {submittingOrder
                          ? 'Submitting Request...'
                          : orderPaymentChoice === 'razorpay'
                          ? 'Proceed to Payment'
                          : 'Submit Service Request'}
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setSvcCatFilter('all')}
                            className={`px-3.5 py-2 text-xs font-semibold rounded-lg ${
                              svcCatFilter === 'all'
                                ? 'bg-blue-600 text-white'
                                : 'border border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            All
                          </button>
                          {categories.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setSvcCatFilter(c.id)}
                              className={`px-3.5 py-2 text-xs font-semibold rounded-lg ${
                                svcCatFilter === c.id
                                  ? 'bg-blue-600 text-white'
                                  : 'border border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              {c.name}
                            </button>
                          ))}
                        </div>
                        <input
                          type="search"
                          value={svcSearch}
                          onChange={(e) => setSvcSearch(e.target.value)}
                          placeholder="Search services..."
                          className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B]"
                        />
                      </div>

                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {services
                          .filter(
                            (s) =>
                              (svcCatFilter === 'all' || s.categoryId === svcCatFilter) &&
                              (!svcSearch.trim() ||
                                s.name.toLowerCase().includes(svcSearch.toLowerCase()))
                          )
                          .map((svc) => (
                            <div
                              key={svc.id}
                              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 flex flex-col justify-between space-y-4"
                            >
                              <div className="space-y-2">
                                <p className="text-xs text-slate-500">
                                  {svc.categoryName} · {svc.deliveryDays}d · {svc.revisionLimit} revisions
                                </p>
                                <p className="text-[11px] font-medium text-blue-600 dark:text-cyan-400">
                                  {svc.fulfillmentMode === 'managed_custom' || svc.creditCost === 0
                                    ? 'Managed / Custom Fulfillment'
                                    : 'Online Digital Delivery'}
                                </p>
                                <h3 className="text-base font-bold">{svc.name}</h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {svc.description}
                                </p>
                              </div>
                              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                                <div>
                                  <p className="text-sm font-bold font-mono tabular-nums">
                                    {formatInr(svc.priceInr)}
                                  </p>
                                  <p className="text-xs font-mono text-blue-600 dark:text-cyan-400">
                                    {svc.creditCost > 0 ? `${svc.creditCost} Credits` : 'Custom Quote'}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOrderingService(svc);
                                    setOrderNonce(makeId('nonce'));
                                    setOrderFiles([]);
                                    setOrderPaymentChoice(svc.creditCost > 0 ? 'credits' : 'pending');
                                  }}
                                  className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                                >
                                  Order Service
                                </button>
                              </div>
                            </div>
                          ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB: MY ORDERS */}
              {tab === 'orders' && (
                <div className="space-y-6">
                  {selectedOrder ? (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-6">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs font-mono text-slate-500">{selectedOrder.orderNumber}</p>
                          <h2 className="text-xl font-bold">{selectedOrder.serviceName}</h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(null)}
                          className="text-xs text-blue-600 dark:text-cyan-400 font-semibold"
                        >
                          Back to All Orders
                        </button>
                      </div>

                      {/* Order Progress Bar */}
                      <div className="grid grid-cols-5 gap-2 text-center">
                        {ORDER_STEPS.map((step, idx) => {
                          const currentIdx = ORDER_STEPS.indexOf(selectedOrder.status);
                          const active =
                            selectedOrder.status === step ||
                            (currentIdx >= idx && currentIdx !== -1) ||
                            selectedOrder.status === 'Completed';
                          return (
                            <div
                              key={step}
                              className={`py-2 px-1 rounded-lg border text-[11px] font-medium ${
                                active
                                  ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-cyan-400'
                                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
                              }`}
                            >
                              {step}
                            </div>
                          );
                        })}
                      </div>

                      <div className="grid md:grid-cols-2 gap-6 text-sm">
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-slate-500">Order Details</p>
                          <p>Status: <span className="font-semibold">{selectedOrder.status}</span></p>
                          <p>Assigned Team: {selectedOrder.assignedStaffName || 'Pending Assignment'}</p>
                          <p className="font-mono tabular-nums">
                            Revisions Used: {selectedOrder.revisionCount} / {selectedOrder.maxRevisions}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 pt-2 whitespace-pre-line">
                            {selectedOrder.requirements}
                          </p>
                          {selectedOrder.referenceLinks && (
                            <p className="text-xs text-slate-500">
                              Reference Links:{' '}
                              {isSafeHttpUrl(selectedOrder.referenceLinks) ? (
                                <a
                                  href={selectedOrder.referenceLinks}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-blue-600 dark:text-cyan-400 hover:underline break-all"
                                >
                                  {selectedOrder.referenceLinks}
                                </a>
                              ) : (
                                <span>{selectedOrder.referenceLinks}</span>
                              )}
                            </p>
                          )}
                          {selectedOrderFiles.length > 0 && (
                            <div className="pt-2 space-y-1">
                              <p className="text-xs font-semibold text-slate-500">Attached Reference Files</p>
                              {selectedOrderFiles.map((f) => (
                                <a
                                  key={f.id}
                                  href={isSafeHttpUrl(f.downloadUrl) ? f.downloadUrl : '#'}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="flex items-center gap-1.5 text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>{f.fileName}</span>
                                </a>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-slate-500">Deliverables &amp; Actions</p>
                          {selectedOrder.deliverableNotes && (
                            <p className="text-xs p-3 rounded-lg bg-slate-50 dark:bg-[#030712] border border-slate-200 dark:border-slate-800">
                              {selectedOrder.deliverableNotes}
                            </p>
                          )}
                          {(selectedOrder.deliverableUrls || []).length > 0 ? (
                            <div className="space-y-1.5">
                              {selectedOrder.deliverableUrls?.map((url, idx) =>
                                isSafeHttpUrl(url) ? (
                                  <a
                                    key={url}
                                    href={url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="flex items-center gap-2 text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Deliverable File #{idx + 1}</span>
                                  </a>
                                ) : (
                                  <span key={url} className="block text-xs text-slate-500">
                                    Deliverable #{idx + 1}: {url}
                                  </span>
                                )
                              )}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500">No deliverables uploaded yet.</p>
                          )}

                          {/* Pay Quoted Order */}
                          {(selectedOrder.status === 'Quotation Sent' ||
                            selectedOrder.status === 'Awaiting Payment') && (
                            <button
                              type="button"
                              onClick={() => {
                                const matchingSvc = services.find((s) => s.id === selectedOrder.serviceId);
                                const quoteCreditCost = matchingSvc?.creditCost || 0;
                                setCheckoutState({
                                  payload: {
                                    title: `Pay Order ${selectedOrder.orderNumber}`,
                                    subtitle: selectedOrder.serviceName,
                                    purpose: 'order',
                                    referenceId: selectedOrder.id,
                                    baseAmountInr: selectedOrder.quotationInr || 0,
                                    userEmail: firebaseUser?.email || '',
                                    userName: userProfile?.displayName || 'Member',
                                    allowCredits: quoteCreditCost > 0,
                                    creditCost: quoteCreditCost,
                                    availableCredits: wallet.availableCredits,
                                  },
                                  onComplete: async (res) => {
                                    await customerPayQuotedOrder({
                                      order: selectedOrder,
                                      paymentMethod: res.gateway,
                                      amountPaidInr: res.amountPaidInr,
                                      creditCost: quoteCreditCost,
                                      razorpayOrderId: res.razorpayOrderId,
                                      razorpayPaymentId: res.razorpayPaymentId,
                                      verificationToken: res.verificationToken,
                                    });
                                    setCheckoutState(null);
                                    setBanner({ type: 'ok', text: 'Order payment recorded.' });
                                    await loadAll();
                                    setSelectedOrder(null);
                                  },
                                });
                              }}
                              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                            >
                              Pay Quoted Amount ({formatInr(selectedOrder.quotationInr || 0)})
                            </button>
                          )}

                          {/* Revision & Completion */}
                          {!['Completed', 'Cancelled', 'Refunded'].includes(selectedOrder.status) && (
                            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                              {selectedOrder.revisionCount < selectedOrder.maxRevisions && (
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={revisionNote}
                                    onChange={(e) => setRevisionNote(e.target.value)}
                                    placeholder="Describe requested revision..."
                                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                                  />
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (!revisionNote.trim()) return;
                                      try {
                                        await customerRequestOrderRevision(selectedOrder, revisionNote);
                                        setRevisionNote('');
                                        setBanner({ type: 'ok', text: 'Revision requested.' });
                                        await loadAll();
                                        setSelectedOrder(null);
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Unable to request revision.',
                                        });
                                      }
                                    }}
                                    className="px-3 py-2 text-xs font-semibold rounded-lg border border-amber-500/40 text-amber-500"
                                  >
                                    Request Revision
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await customerConfirmOrderComplete(selectedOrder.id);
                                    setBanner({ type: 'ok', text: 'Order confirmed as completed.' });
                                    await loadAll();
                                    setSelectedOrder(null);
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Unable to confirm completion.',
                                    });
                                  }
                                }}
                                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white"
                              >
                                Confirm Completion
                              </button>
                            </div>
                          )}

                          {selectedOrder.status === 'Completed' && (
                            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                              <p className="text-xs font-semibold">Leave a Review</p>
                              <div className="flex gap-2">
                                <select
                                  value={reviewRating}
                                  onChange={(e) => setReviewRating(Number(e.target.value))}
                                  className="px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                                >
                                  {[5, 4, 3, 2, 1].map((n) => (
                                    <option key={n} value={n}>{n} / 5</option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  value={reviewComment}
                                  onChange={(e) => setReviewComment(e.target.value)}
                                  placeholder="Share your feedback..."
                                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!reviewComment.trim()) return;
                                    try {
                                      await submitServiceReview({
                                        userId: uid,
                                        userName: userProfile?.displayName || 'Member',
                                        serviceId: selectedOrder.serviceId,
                                        orderId: selectedOrder.id,
                                        rating: reviewRating,
                                        comment: reviewComment,
                                      });
                                      setReviewComment('');
                                      setBanner({ type: 'ok', text: 'Thank you for your review.' });
                                    } catch (err) {
                                      setBanner({
                                        type: 'err',
                                        text: err instanceof Error ? err.message : 'Unable to submit review.',
                                      });
                                    }
                                  }}
                                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white"
                                >
                                  Submit
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold">Order History</h2>
                        <button
                          type="button"
                          onClick={() => setTab('services')}
                          className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white"
                        >
                          New Order
                        </button>
                      </div>
                      {orders.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6">No service orders found.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                              <tr>
                                <th className="py-2 pr-4">Order</th>
                                <th className="py-2 pr-4">Service</th>
                                <th className="py-2 pr-4">Status</th>
                                <th className="py-2 pr-4">Payment</th>
                                <th className="py-2 pr-4">Date</th>
                                <th className="py-2 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                              {orders.map((ord) => (
                                <tr key={ord.id}>
                                  <td className="py-3 pr-4 font-mono">{ord.orderNumber}</td>
                                  <td className="py-3 pr-4 font-semibold">{ord.serviceName}</td>
                                  <td className="py-3 pr-4">{ord.status}</td>
                                  <td className="py-3 pr-4 font-mono tabular-nums">
                                    {ord.creditsUsed
                                      ? `${ord.creditsUsed} CR`
                                      : ord.amountPaidInr
                                      ? formatInr(ord.amountPaidInr)
                                      : ord.quotationInr
                                      ? `Quote: ${formatInr(ord.quotationInr)}`
                                      : 'Pending'}
                                  </td>
                                  <td className="py-3 pr-4">{formatDateTime(ord.createdAt)}</td>
                                  <td className="py-3 text-right">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedOrder(ord)}
                                      className="text-blue-600 dark:text-cyan-400 font-semibold hover:underline"
                                    >
                                      Open
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: WEBSITE & APP PROJECTS */}
              {tab === 'projects' && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-lg font-bold">Website &amp; App Projects</h2>
                      <p className="text-xs text-slate-500">
                        Submit custom briefs, review formal quotations, track milestones, and receive final builds.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowProjectForm((v) => !v)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Submit Project Brief</span>
                    </button>
                  </div>

                  {showProjectForm && (
                    <form
                      onSubmit={handleCreateProject}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 max-w-2xl"
                    >
                      <h3 className="text-base font-bold">New Custom Development Brief</h3>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={projTitle}
                          onChange={(e) => setProjTitle(e.target.value)}
                          placeholder="Project title"
                          className="px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <select
                          value={projType}
                          onChange={(e) => setProjType(e.target.value)}
                          className="px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          <option>Landing Page Development</option>
                          <option>Business Website</option>
                          <option>E-Commerce Website</option>
                          <option>Portfolio Website</option>
                          <option>Android Application Development</option>
                          <option>Custom Software Project</option>
                        </select>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <select
                          value={projBudget}
                          onChange={(e) => setProjBudget(e.target.value)}
                          className="px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        >
                          <option>₹5,000 - ₹10,000</option>
                          <option>₹10,000 - ₹25,000</option>
                          <option>₹25,000 - ₹75,000</option>
                          <option>₹75,000+</option>
                        </select>
                        <input
                          type="text"
                          value={projLinks}
                          onChange={(e) => setProjLinks(e.target.value)}
                          placeholder="Reference URLs (Figma, inspiration sites)"
                          className="px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                      </div>
                      <textarea
                        required
                        rows={4}
                        value={projDesc}
                        onChange={(e) => setProjDesc(e.target.value)}
                        placeholder="Describe features, pages/screens, integrations, and timeline..."
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <button
                        type="submit"
                        className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                      >
                        Submit Brief for Quotation
                      </button>
                    </form>
                  )}

                  {projects.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-8 text-center text-xs text-slate-500">
                      No custom website or app projects submitted yet.
                    </div>
                  ) : (
                    <div className="grid md:grid-cols-2 gap-5">
                      {projects.map((prj) => (
                        <div
                          key={prj.id}
                          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-mono text-slate-500">
                                {prj.projectNumber} · {prj.projectType}
                              </p>
                              <h3 className="text-base font-bold mt-0.5">{prj.title}</h3>
                            </div>
                            <span className="text-xs font-semibold text-blue-600 dark:text-cyan-400">
                              {prj.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3">
                            {prj.description}
                          </p>
                          <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                            <div>
                              <span className="text-slate-500">Quotation:</span>{' '}
                              <span className="font-mono font-semibold">
                                {prj.quotationInr ? formatInr(prj.quotationInr) : 'Pending Quote'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500">Deadline:</span>{' '}
                              <span>{prj.deadline || 'TBD'}</span>
                            </div>
                          </div>

                          {(prj.milestones || []).length > 0 && (
                            <div className="space-y-1.5 pt-2">
                              <p className="text-xs font-semibold text-slate-500">Milestones</p>
                              {prj.milestones?.map((m) => (
                                <div key={m.id} className="flex justify-between text-xs">
                                  <span>{m.title}</span>
                                  <span className="font-mono text-slate-500">{m.status}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {(prj.finalDeliveryUrls || []).length > 0 && (
                            <div className="space-y-1">
                              <p className="text-xs font-semibold text-emerald-500">Final Delivery Files</p>
                              {prj.finalDeliveryUrls?.map((u, i) =>
                                isSafeHttpUrl(u) ? (
                                  <a
                                    key={u}
                                    href={u}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                                  >
                                    Delivery Link #{i + 1}
                                  </a>
                                ) : (
                                  <span key={u} className="block text-xs text-slate-500">
                                    Delivery #{i + 1}: {u}
                                  </span>
                                )
                              )}
                            </div>
                          )}

                          {/* Project File Attachments */}
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-500">Project Files</span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const list = await fetchFilesForContext(uid, prj.id);
                                    setProjFilesMap((prev) => ({ ...prev, [prj.id]: list }));
                                  }}
                                  className="text-[11px] text-blue-600 dark:text-cyan-400 hover:underline"
                                >
                                  View Files
                                </button>
                                <label className="text-[11px] font-semibold text-blue-600 dark:text-cyan-400 cursor-pointer hover:underline">
                                  Upload File
                                  <input
                                    type="file"
                                    className="hidden"
                                    onChange={async (e) => {
                                      const f = e.target.files?.[0];
                                      if (!f) return;
                                      try {
                                        const asset = await uploadAttachment({
                                          ownerId: uid,
                                          contextType: 'project',
                                          contextId: prj.id,
                                          file: f,
                                        });
                                        setProjFilesMap((prev) => ({
                                          ...prev,
                                          [prj.id]: [...(prev[prj.id] || []), asset],
                                        }));
                                        setBanner({ type: 'ok', text: `Uploaded ${asset.fileName}` });
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Upload failed.',
                                        });
                                      }
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                            {(projFilesMap[prj.id] || []).length > 0 && (
                              <ul className="space-y-1">
                                {(projFilesMap[prj.id] || []).map((f) => (
                                  <li key={f.id}>
                                    <a
                                      href={isSafeHttpUrl(f.downloadUrl) ? f.downloadUrl : '#'}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                                    >
                                      {f.fileName}
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {prj.status === 'Quotation Sent' && (prj.quotationInr || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCheckoutState({
                                  payload: {
                                    title: `Project ${prj.projectNumber}`,
                                    subtitle: prj.title,
                                    purpose: 'project',
                                    referenceId: prj.id,
                                    baseAmountInr: prj.quotationInr || 0,
                                    userEmail: firebaseUser?.email || '',
                                    userName: userProfile?.displayName || 'Member',
                                  },
                                  onComplete: async (res) => {
                                    if (res.gateway === 'credits') return;
                                    await customerPayProjectQuotation({
                                      project: prj,
                                      gateway: res.gateway,
                                      amountPaidInr: res.amountPaidInr,
                                      razorpayOrderId: res.razorpayOrderId || '',
                                      razorpayPaymentId: res.razorpayPaymentId || '',
                                      verificationToken: res.verificationToken || '',
                                    });
                                    setCheckoutState(null);
                                    setBanner({
                                      type: 'ok',
                                      text:
                                        res.gateway === 'manual'
                                          ? 'Manual payment submitted for admin verification.'
                                          : 'Project quotation paid and confirmed.',
                                    });
                                    await loadAll();
                                  },
                                });
                              }}
                              className="w-full py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                            >
                              Accept &amp; Pay Quotation ({formatInr(prj.quotationInr || 0)})
                            </button>
                          )}

                          {!['Submitted', 'Under Review', 'Completed', 'Cancelled'].includes(prj.status) && (
                            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={projRevisionNotes[prj.id] || ''}
                                  onChange={(e) =>
                                    setProjRevisionNotes((prev) => ({ ...prev, [prj.id]: e.target.value }))
                                  }
                                  placeholder="Project revision / feedback..."
                                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const note = (projRevisionNotes[prj.id] || '').trim();
                                    if (!note) return;
                                    try {
                                      await customerRequestProjectRevision(prj, note);
                                      setProjRevisionNotes((prev) => ({ ...prev, [prj.id]: '' }));
                                      setBanner({ type: 'ok', text: 'Project revision requested.' });
                                      await loadAll();
                                    } catch (err) {
                                      setBanner({
                                        type: 'err',
                                        text: err instanceof Error ? err.message : 'Unable to request revision.',
                                      });
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-500 text-xs font-semibold whitespace-nowrap"
                                >
                                  Revision
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await customerConfirmProjectComplete(prj.id);
                                    setBanner({ type: 'ok', text: 'Project marked as completed.' });
                                    await loadAll();
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Unable to confirm completion.',
                                    });
                                  }
                                }}
                                className="w-full py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                              >
                                Confirm Project Completion
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: SOCIAL MEDIA MANAGEMENT */}
              {tab === 'social' && (
                <div className="space-y-6">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-4 text-xs text-slate-600 dark:text-slate-300">
                    Social media deliverables (post designs, captions, content calendars, and monthly performance reports) are prepared by our studio for your review and approval. Posts are never auto-published to external platforms without an explicitly authorized platform API integration.
                  </div>

                  <div className="grid lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={handleSubmitSocial}
                      className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 h-fit"
                    >
                      <h2 className="text-base font-bold">Request Social Content</h2>
                      <select
                        value={socPlatform}
                        onChange={(e) => setSocPlatform(e.target.value as SocialRequest['platform'])}
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        <option>Instagram</option>
                        <option>LinkedIn</option>
                        <option>YouTube</option>
                        <option>X</option>
                        <option>Facebook</option>
                      </select>
                      <select
                        value={socType}
                        onChange={(e) => setSocType(e.target.value as SocialRequest['requestType'])}
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      >
                        <option>Post Design</option>
                        <option>Caption Writing</option>
                        <option>Content Calendar</option>
                        <option>Profile Optimization</option>
                        <option>Monthly Package</option>
                        <option>Performance Report</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={socTitle}
                        onChange={(e) => setSocTitle(e.target.value)}
                        placeholder="Campaign / post title"
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <input
                        type="date"
                        value={socDate}
                        onChange={(e) => setSocDate(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <textarea
                        required
                        rows={3}
                        value={socBrief}
                        onChange={(e) => setSocBrief(e.target.value)}
                        placeholder="Topic, key message, CTA, and target audience..."
                        className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                      <button
                        type="submit"
                        className="w-full py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                      >
                        Submit Content Request
                      </button>
                    </form>

                    <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      <h2 className="text-base font-bold">Content Calendar &amp; Approval Queue</h2>
                      {socialRequests.length === 0 ? (
                        <p className="text-xs text-slate-500">No social media requests yet.</p>
                      ) : (
                        <div className="space-y-4">
                          {socialRequests.map((item) => (
                            <div
                              key={item.id}
                              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold">
                                  {item.platform} · {item.requestType}
                                </span>
                                <span className="text-blue-600 dark:text-cyan-400 font-semibold">
                                  {item.status}
                                </span>
                              </div>
                              <p className="text-sm font-bold">{item.title}</p>
                              <p className="text-xs text-slate-500">{item.brief}</p>
                              {item.scheduledDate && (
                                <p className="text-xs font-mono text-slate-500">
                                  Target Date: {item.scheduledDate}
                                </p>
                              )}
                              {item.captionDraft && (
                                <p className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-[#030712] border border-slate-200 dark:border-slate-800">
                                  Caption Draft: {item.captionDraft}
                                </p>
                              )}
                              {item.assetUrl && isSafeHttpUrl(item.assetUrl) && (
                                <a
                                  href={item.assetUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-block text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                                >
                                  View Delivered Design / Report
                                </a>
                              )}
                              {item.status === 'Awaiting Approval' && (
                                <div className="flex gap-2 pt-2">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await customerApproveSocialItem(item.id, 'Approved');
                                        await loadAll();
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Unable to approve item.',
                                        });
                                      }
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                                  >
                                    Approve Content
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await customerApproveSocialItem(item.id, 'Changes Requested');
                                        await loadAll();
                                      } catch (err) {
                                        setBanner({
                                          type: 'err',
                                          text: err instanceof Error ? err.message : 'Unable to request changes.',
                                        });
                                      }
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-500 text-xs font-semibold"
                                  >
                                    Request Changes
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: CREDIT WALLET & TRANSACTIONS */}
              {tab === 'wallet' && (
                <div className="space-y-6">
                  <div className="grid sm:grid-cols-3 gap-4">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500">Available Credits</p>
                      <p className="text-3xl font-extrabold font-mono tabular-nums text-blue-600 dark:text-cyan-400 mt-1">
                        {wallet.availableCredits}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500">Used Credits</p>
                      <p className="text-3xl font-extrabold font-mono tabular-nums mt-1">
                        {wallet.usedCredits}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                      <p className="text-xs text-slate-500">Credit Expiry</p>
                      <p className="text-lg font-bold mt-2">
                        {wallet.expiryDate ? formatDateTime(wallet.expiryDate) : 'With Active Plan'}
                      </p>
                    </div>
                  </div>

                  {/* Permanent Credit Ledger */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <h2 className="text-base font-bold">Immutable Credit Ledger</h2>
                    {ledger.length === 0 ? (
                      <p className="text-xs text-slate-500">No credit movements yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-4">Date</th>
                              <th className="py-2 pr-4">Type</th>
                              <th className="py-2 pr-4">Description</th>
                              <th className="py-2 pr-4 text-right">Change</th>
                              <th className="py-2 text-right">Balance</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {ledger.map((entry) => (
                              <tr key={entry.id}>
                                <td className="py-2.5 pr-4">{formatDateTime(entry.createdAt)}</td>
                                <td className="py-2.5 pr-4">{entry.type}</td>
                                <td className="py-2.5 pr-4">{entry.description}</td>
                                <td
                                  className={`py-2.5 pr-4 text-right font-mono tabular-nums font-semibold ${
                                    entry.amount >= 0 ? 'text-emerald-500' : 'text-red-500'
                                  }`}
                                >
                                  {entry.amount >= 0 ? `+${entry.amount}` : entry.amount}
                                </td>
                                <td className="py-2.5 text-right font-mono tabular-nums">
                                  {entry.balanceAfter}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Transactions & Receipts */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                    <h2 className="text-base font-bold">Payment Transactions &amp; Receipts</h2>
                    {transactions.length === 0 ? (
                      <p className="text-xs text-slate-500">No transactions yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-4">Receipt</th>
                              <th className="py-2 pr-4">Purpose</th>
                              <th className="py-2 pr-4">Gateway</th>
                              <th className="py-2 pr-4">Status</th>
                              <th className="py-2 pr-4 text-right">Amount</th>
                              <th className="py-2 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {transactions.map((tx) => (
                              <tr key={tx.id}>
                                <td className="py-2.5 pr-4 font-mono">{tx.receiptNumber}</td>
                                <td className="py-2.5 pr-4 capitalize">{tx.purpose}</td>
                                <td className="py-2.5 pr-4 capitalize">{tx.gateway}</td>
                                <td className="py-2.5 pr-4">{tx.status}</td>
                                <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold">
                                  {formatInr(tx.amountInr)}
                                </td>
                                <td className="py-2.5 text-right space-x-3">
                                  <button
                                    type="button"
                                    onClick={() => setReceiptTxn(tx)}
                                    className="text-blue-600 dark:text-cyan-400 font-semibold"
                                  >
                                    Receipt
                                  </button>
                                  {tx.status === 'verified' &&
                                    tx.amountInr > 0 &&
                                    !refunds.some(
                                      (r) =>
                                        r.transactionId === tx.id &&
                                        ['requested', 'approved', 'processed'].includes(r.status)
                                    ) && (
                                      <button
                                        type="button"
                                        onClick={() => setRefundTxn(tx)}
                                        className="text-amber-500 font-semibold"
                                      >
                                        Refund
                                      </button>
                                    )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {refunds.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                        <p className="font-semibold">Refund Requests</p>
                        {refunds.map((r) => (
                          <p key={r.id} className="text-slate-500">
                            {r.transactionId} · {formatInr(r.amountInr)} · Status: {r.status}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB: SUPPORT TICKETS & CRM */}
              {tab === 'support' && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold">Support Tickets</h2>
                      <button
                        type="button"
                        onClick={() => setShowTicketForm((v) => !v)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                      >
                        New Ticket
                      </button>
                    </div>

                    {showTicketForm && (
                      <form
                        onSubmit={handleCreateTicket}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-3"
                      >
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={tktCategory}
                            onChange={(e) => setTktCategory(e.target.value)}
                            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                          >
                            <option>Order Support</option>
                            <option>Billing &amp; Payments</option>
                            <option>Membership &amp; Credits</option>
                            <option>Technical Issue</option>
                          </select>
                          <select
                            value={tktPriority}
                            onChange={(e) => setTktPriority(e.target.value as SupportTicket['priority'])}
                            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                          >
                            <option>Low</option>
                            <option>Medium</option>
                            <option>High</option>
                            <option>Urgent</option>
                          </select>
                        </div>
                        <input
                          type="text"
                          required
                          value={tktSubject}
                          onChange={(e) => setTktSubject(e.target.value)}
                          placeholder="Ticket subject"
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <textarea
                          required
                          rows={3}
                          value={tktDesc}
                          onChange={(e) => setTktDesc(e.target.value)}
                          placeholder="Describe your question or issue..."
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                        />
                        <button
                          type="submit"
                          className="w-full py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                        >
                          Submit Ticket
                        </button>
                      </form>
                    )}

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] divide-y divide-slate-200 dark:divide-slate-800">
                      {tickets.length === 0 ? (
                        <p className="p-5 text-xs text-slate-500">No support tickets yet.</p>
                      ) : (
                        tickets.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSelectedTicket(t)}
                            className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                              selectedTicket?.id === t.id ? 'bg-blue-600/5' : ''
                            }`}
                          >
                            <div className="flex justify-between text-xs text-slate-500">
                              <span className="font-mono">{t.ticketNumber}</span>
                              <span>{t.status}</span>
                            </div>
                            <p className="text-sm font-semibold mt-1 truncate">{t.subject}</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {t.category} · Priority: {t.priority}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-7 space-y-4">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
                      {selectedTicket ? (
                        <>
                          <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-mono text-slate-500">
                                {selectedTicket.ticketNumber} · {selectedTicket.status}
                              </p>
                              <h3 className="text-base font-bold">{selectedTicket.subject}</h3>
                            </div>
                            {selectedTicket.status !== 'Closed' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await customerCloseTicket(selectedTicket.id);
                                    setSelectedTicket({ ...selectedTicket, status: 'Closed' });
                                    setBanner({ type: 'ok', text: 'Support ticket closed.' });
                                    await loadAll();
                                  } catch (err) {
                                    setBanner({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Unable to close ticket.',
                                    });
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                              >
                                Close Ticket
                              </button>
                            )}
                          </div>
                          <div className="space-y-3 max-h-72 overflow-y-auto">
                            {messages
                              .filter((m) => m.threadId === selectedTicket.id)
                              .map((m) => (
                                <div
                                  key={m.id}
                                  className={`p-3 rounded-xl text-xs ${
                                    m.senderRole === 'customer'
                                      ? 'bg-blue-600/10 border border-blue-600/20 ml-6'
                                      : 'bg-slate-100 dark:bg-[#030712] border border-slate-200 dark:border-slate-800 mr-6'
                                  }`}
                                >
                                  <p className="font-semibold mb-1">
                                    {m.senderName} ({m.senderRole})
                                  </p>
                                  <p>{m.body}</p>
                                </div>
                              ))}
                          </div>
                          {selectedTicket.status !== 'Closed' && (
                            <form onSubmit={handleSendTicketReply} className="flex gap-2">
                              <input
                                type="text"
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                placeholder="Write a reply..."
                                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                              />
                              <button
                                type="submit"
                                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Send</span>
                              </button>
                            </form>
                          )}
                        </>
                      ) : (
                        <p className="text-xs text-slate-500 py-8 text-center">
                          Select a support ticket to view conversation history and reply.
                        </p>
                      )}
                    </div>

                    {/* WhatsApp Communication History */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-3">
                      <h3 className="text-sm font-bold flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-emerald-500" />
                        <span>WhatsApp Communication History</span>
                      </h3>
                      {messages.filter((m) => m.channel === 'whatsapp').length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No WhatsApp messages logged yet. Opt-in consent is{' '}
                          {userProfile?.whatsappConsent ? 'enabled' : 'disabled'} in your profile.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {messages
                            .filter((m) => m.channel === 'whatsapp')
                            .map((m) => (
                              <div key={m.id} className="text-xs p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                                <div className="flex justify-between text-slate-500">
                                  <span>{m.templateName || 'Direct Update'}</span>
                                  <span>{m.deliveryStatus}</span>
                                </div>
                                <p className="mt-1">{m.body}</p>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: NOTIFICATIONS */}
              {tab === 'notifications' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 max-w-3xl">
                  <h2 className="text-lg font-bold">Notifications</h2>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-slate-500">You are all caught up.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {notifications.map((n) => (
                        <div key={n.id} className="py-3 flex items-start justify-between gap-4">
                          <div>
                            <p className={`text-sm font-semibold ${n.read ? 'text-slate-500' : ''}`}>
                              {n.title}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">{n.body}</p>
                          </div>
                          {!n.read && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await markNotificationRead(n.id);
                                  await loadAll();
                                } catch (err) {
                                  setBanner({
                                    type: 'err',
                                    text: err instanceof Error ? err.message : 'Unable to update notification.',
                                  });
                                }
                              }}
                              className="text-xs text-blue-600 dark:text-cyan-400 font-semibold shrink-0"
                            >
                              Mark Read
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: PROFILE */}
              {tab === 'profile' && (
                <form
                  onSubmit={handleSaveProfile}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 max-w-2xl"
                >
                  <h2 className="text-lg font-bold">Customer Profile &amp; Social Accounts</h2>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-medium text-slate-500">Full Name</label>
                      <input
                        type="text"
                        required
                        value={profName}
                        onChange={(e) => setProfName(e.target.value)}
                        className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500">Email (Verified: {String(Boolean(firebaseUser?.emailVerified))})</label>
                      <input
                        type="text"
                        disabled
                        value={firebaseUser?.email || ''}
                        className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#030712]/50 text-slate-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500">Phone / WhatsApp (+91...)</label>
                      <input
                        type="tel"
                        value={profPhone}
                        onChange={(e) => setProfPhone(e.target.value)}
                        className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500">Company / Brand Name</label>
                      <input
                        type="text"
                        value={profCompany}
                        onChange={(e) => setProfCompany(e.target.value)}
                        className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500">Profile Photo URL</label>
                      <input
                        type="url"
                        value={profPhoto}
                        onChange={(e) => setProfPhoto(e.target.value)}
                        className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500">Website URL</label>
                      <input
                        type="url"
                        value={profWeb}
                        onChange={(e) => setProfWeb(e.target.value)}
                        className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500">Instagram Handle</label>
                      <input
                        type="text"
                        value={profIg}
                        onChange={(e) => setProfIg(e.target.value)}
                        placeholder="@brand"
                        className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500">LinkedIn / YouTube</label>
                      <input
                        type="text"
                        value={profLi}
                        onChange={(e) => setProfLi(e.target.value)}
                        placeholder="https://linkedin.com/in/..."
                        className="w-full mt-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2.5 text-xs pt-2">
                    <input
                      type="checkbox"
                      checked={profWhatsapp}
                      onChange={(e) => setProfWhatsapp(e.target.checked)}
                      className="rounded"
                    />
                    <span>I consent to receive order updates and renewal reminders via WhatsApp Business API.</span>
                  </label>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    Save Profile
                  </button>
                </form>
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (5 tabs, <=15% mobile height) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#080F23]/95 backdrop-blur-md grid grid-cols-5 items-center">
        {(
          [
            ['overview', 'Home', Home],
            ['services', 'Services', ShoppingBag],
            ['orders', 'Orders', Layers],
            ['wallet', 'Wallet', Wallet],
            ['support', 'Support', HelpCircle],
          ] as [CustomerTab, string, React.ComponentType<{ className?: string }>][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              tab === id ? 'text-blue-600 dark:text-cyan-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Icon className="w-5 h-5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Receipt Modal */}
      {receiptTxn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
            <h3 className="text-lg font-bold">Payment Receipt</h3>
            <div className="space-y-2 text-xs font-mono border-y border-slate-200 dark:border-slate-800 py-4">
              <p>Receipt #: {receiptTxn.receiptNumber}</p>
              <p>Transaction ID: {receiptTxn.id}</p>
              <p>Purpose: {receiptTxn.purpose}</p>
              <p>Gateway: {receiptTxn.gateway}</p>
              <p>Status: {receiptTxn.status}</p>
              <p>Amount: {formatInr(receiptTxn.amountInr)}</p>
              {receiptTxn.razorpayPaymentId && <p>Gateway Ref: {receiptTxn.razorpayPaymentId}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceiptTxn(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Refund Request Modal */}
      {refundTxn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4">
            <h3 className="text-lg font-bold">Request Refund</h3>
            <p className="text-xs text-slate-500">
              Receipt {refundTxn.receiptNumber} · {formatInr(refundTxn.amountInr)}
            </p>
            <textarea
              rows={3}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Explain why you are requesting a refund..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTxn(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!refundReason.trim()) return;
                  try {
                    await submitRefundRequest({
                      userId: uid,
                      userEmail: firebaseUser?.email || '',
                      transaction: refundTxn,
                      reason: refundReason,
                    });
                    setRefundTxn(null);
                    setRefundReason('');
                    setBanner({ type: 'ok', text: 'Refund request submitted for admin review.' });
                    await loadAll();
                  } catch (err) {
                    setBanner({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Unable to submit refund request.',
                    });
                  }
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white"
              >
                Submit Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Razorpay Checkout Modal */}
      {checkoutState && (
        <RazorpayCheckoutModal
          payload={checkoutState.payload}
          settings={settings}
          onClose={() => setCheckoutState(null)}
          onSuccess={checkoutState.onComplete}
        />
      )}
    </div>
  );
}
