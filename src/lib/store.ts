import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  db,
  handleFirestoreError,
  makeId,
  OperationType,
  sanitizeId,
  storage,
} from './firebase';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLANS,
  DEFAULT_SERVICES,
  DEFAULT_SITE_SETTINGS,
} from './defaults';
import {
  MAX_LEN,
  type AdminMember,
  type AuditLog,
  type Coupon,
  type CreditLedgerEntry,
  type CreditWallet,
  type FileAsset,
  type Membership,
  type MembershipPlan,
  type Message,
  type Notification,
  type RefundRequest,
  type ServiceCategory,
  type ServiceItem,
  type ServiceOrder,
  type ServiceReview,
  type SiteSettings,
  type SocialRequest,
  type StaffMember,
  type SupportTicket,
  type Transaction,
  type UserProfile,
  type WebAppProject,
} from '../types/domain';
import { dispatchNotification, syncRecordsToPostgres } from './api';

const clip = (val: string | undefined, max: number) => (val || '').trim().slice(0, max);

function mirrorDoc(collectionName: string, docId: string, payloadKey: string): void {
  void (async () => {
    try {
      const snap = await getDoc(doc(db, collectionName, docId));
      if (snap.exists()) {
        await syncRecordsToPostgres({ [payloadKey]: [snap.data()] });
      }
    } catch {
      // Non-fatal mirror sync
    }
  })();
}

// --- Audit & Notification Helpers ---
export async function logAudit(entry: {
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  const id = makeId('aud');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      actorUid: sanitizeId(entry.actorUid),
      actorEmail: clip(entry.actorEmail, MAX_LEN.email) || 'unknown',
      actorRole: clip(entry.actorRole, 60) || 'user',
      action: clip(entry.action, 120),
      targetCollection: clip(entry.targetCollection, 60),
      targetId: clip(entry.targetId, MAX_LEN.id),
      summary: clip(entry.summary, 500),
      createdAt: serverTimestamp(),
    });
    mirrorDoc('audit_logs', id, 'auditLogs');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `audit_logs/${id}`);
  }
}

export async function createNotification(entry: {
  recipientUid: string;
  recipientRole: 'customer' | 'admin';
  title: string;
  body: string;
  category?: string;
}): Promise<void> {
  const id = makeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientUid: sanitizeId(entry.recipientUid),
      recipientRole: entry.recipientRole,
      title: clip(entry.title, 160),
      body: clip(entry.body, 600),
      category: clip(entry.category || 'general', 60),
      read: false,
      createdAt: serverTimestamp(),
    });
    mirrorDoc('notifications', id, 'notifications');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

// --- Public Settings & Catalog Reads ---
export async function fetchSiteSettings(): Promise<SiteSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'site'));
    if (snap.exists()) {
      return { ...DEFAULT_SITE_SETTINGS, ...(snap.data() as SiteSettings), id: 'site' };
    }
    return DEFAULT_SITE_SETTINGS;
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}

export async function saveSiteSettings(settings: SiteSettings): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'site'), {
      ...settings,
      id: 'site',
      siteName: clip(settings.siteName, 120) || 'Mubarak Digital Club',
      currency: clip(settings.currency, 10) || 'INR',
      taxPercent: Math.min(50, Math.max(0, Number(settings.taxPercent) || 0)),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('settings', 'site', 'settings');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/site');
  }
}

export async function fetchPlans(includeInactive = false): Promise<MembershipPlan[]> {
  try {
    const q = query(collection(db, 'plans'), limit(50));
    const snap = await getDocs(q);
    if (snap.empty) {
      return includeInactive ? DEFAULT_PLANS : DEFAULT_PLANS.filter((p) => p.active);
    }
    const list = snap.docs.map((d) => d.data() as MembershipPlan);
    const filtered = includeInactive ? list : list.filter((p) => p.active);
    return filtered.sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  } catch {
    return includeInactive ? DEFAULT_PLANS : DEFAULT_PLANS.filter((p) => p.active);
  }
}

export async function fetchCategories(includeInactive = false): Promise<ServiceCategory[]> {
  try {
    const q = query(collection(db, 'categories'), limit(50));
    const snap = await getDocs(q);
    if (snap.empty) {
      return includeInactive ? DEFAULT_CATEGORIES : DEFAULT_CATEGORIES.filter((c) => c.active);
    }
    const list = snap.docs.map((d) => d.data() as ServiceCategory);
    const filtered = includeInactive ? list : list.filter((c) => c.active);
    return filtered.sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  } catch {
    return includeInactive ? DEFAULT_CATEGORIES : DEFAULT_CATEGORIES.filter((c) => c.active);
  }
}

export async function fetchServices(includeInactive = false): Promise<ServiceItem[]> {
  try {
    const q = query(collection(db, 'services'), limit(100));
    const snap = await getDocs(q);
    if (snap.empty) {
      return includeInactive ? DEFAULT_SERVICES : DEFAULT_SERVICES.filter((s) => s.active);
    }
    const list = snap.docs.map((d) => d.data() as ServiceItem);
    return includeInactive ? list : list.filter((s) => s.active);
  } catch {
    return includeInactive ? DEFAULT_SERVICES : DEFAULT_SERVICES.filter((s) => s.active);
  }
}

export async function fetchApprovedReviews(): Promise<ServiceReview[]> {
  try {
    const q = query(collection(db, 'reviews'), where('approved', '==', true), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ServiceReview);
  } catch {
    return [];
  }
}

// --- Explicit Admin One-Time Catalog Initialization ---
export async function initializeDefaultCatalog(adminUid: string, adminEmail: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'settings', 'site'), {
      ...DEFAULT_SITE_SETTINGS,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'admins', sanitizeId(adminUid)), {
      uid: sanitizeId(adminUid),
      email: clip(adminEmail, MAX_LEN.email),
      name: 'Platform Owner',
      role: 'Super Admin',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const plan of DEFAULT_PLANS) {
      batch.set(doc(db, 'plans', plan.id), {
        ...plan,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const cat of DEFAULT_CATEGORIES) {
      batch.set(doc(db, 'categories', cat.id), {
        ...cat,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const svc of DEFAULT_SERVICES) {
      batch.set(doc(db, 'services', svc.id), {
        ...svc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    void syncRecordsToPostgres({
      settings: [{ ...DEFAULT_SITE_SETTINGS, id: 'site' }],
      plans: DEFAULT_PLANS,
      categories: DEFAULT_CATEGORIES,
      services: DEFAULT_SERVICES,
    });
    await logAudit({
      actorUid: adminUid,
      actorEmail: adminEmail,
      actorRole: 'Super Admin',
      action: 'INITIALIZE_CATALOG',
      targetCollection: 'settings',
      targetId: 'site',
      summary: 'Initialized default plans, categories, services, and Super Admin record.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_init_catalog');
  }
}

// --- Customer Profile & Wallet Bootstrap ---
export async function ensureUserProfileAndWallet(params: {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phone?: string;
}): Promise<{ profile: UserProfile; wallet: CreditWallet }> {
  const uid = sanitizeId(params.uid);
  const userRef = doc(db, 'users', uid);
  const walletRef = doc(db, 'credit_wallets', uid);

  let profile: UserProfile;
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const payload: UserProfile = {
        uid,
        displayName: clip(params.displayName || params.email.split('@')[0] || 'Member', MAX_LEN.displayName),
        email: clip(params.email, MAX_LEN.email),
        phone: clip(params.phone || '', MAX_LEN.phone),
        photoURL: clip(params.photoURL || '', MAX_LEN.url),
        status: 'active',
        whatsappConsent: false,
      };
      await setDoc(userRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      profile = payload;
      void dispatchNotification({
        recipientEmail: payload.email,
        subject: 'Welcome to Mubarak Digital Club',
        body: `Hello ${payload.displayName}, welcome to Mubarak Digital Club! Your customer portal and service credit wallet are ready.`,
        templateName: 'welcome_member',
      });
    } else {
      profile = snap.data() as UserProfile;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  let wallet: CreditWallet;
  try {
    const wSnap = await getDoc(walletRef);
    if (!wSnap.exists()) {
      const initial: CreditWallet = {
        userId: uid,
        availableCredits: 0,
        usedCredits: 0,
        totalEarnedCredits: 0,
      };
      await setDoc(walletRef, {
        ...initial,
        updatedAt: serverTimestamp(),
      });
      wallet = initial;
    } else {
      wallet = wSnap.data() as CreditWallet;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `credit_wallets/${uid}`);
  }

  void syncRecordsToPostgres({ users: [profile], creditWallets: [wallet] });
  return { profile, wallet };
}

export async function updateCustomerProfile(
  uid: string,
  updates: Partial<UserProfile>
): Promise<void> {
  const safeUid = sanitizeId(uid);
  try {
    await updateDoc(doc(db, 'users', safeUid), {
      displayName: clip(updates.displayName, MAX_LEN.displayName) || 'Member',
      phone: clip(updates.phone, MAX_LEN.phone),
      photoURL: clip(updates.photoURL, MAX_LEN.url),
      whatsappConsent: Boolean(updates.whatsappConsent),
      companyName: clip(updates.companyName, 120),
      instagramHandle: clip(updates.instagramHandle, 100),
      linkedinUrl: clip(updates.linkedinUrl, 300),
      youtubeChannel: clip(updates.youtubeChannel, 300),
      websiteUrl: clip(updates.websiteUrl, 300),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('users', safeUid, 'users');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${safeUid}`);
  }
}

// --- Scoped Customer Queries ---
async function listByUser<T>(collectionName: string, uid: string, maxRows = 50): Promise<T[]> {
  try {
    const q = query(
      collection(db, collectionName),
      where('userId', '==', sanitizeId(uid)),
      limit(maxRows)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export async function fetchCustomerMemberships(uid: string): Promise<Membership[]> {
  const list = await listByUser<Membership>('memberships', uid, 30);
  // Automatic expiry check for customer's active memberships
  const now = Date.now();
  for (const m of list) {
    if (m.status === 'active' && m.expiryDate && new Date(m.expiryDate).getTime() < now) {
      try {
        await updateDoc(doc(db, 'memberships', m.id), {
          status: 'expired',
          updatedAt: serverTimestamp(),
        });
        m.status = 'expired';
      } catch {
        // Non-fatal
      }
    }
  }
  return list;
}

export const fetchCustomerOrders = (uid: string) => listByUser<ServiceOrder>('orders', uid, 60);
export const fetchCustomerProjects = (uid: string) => listByUser<WebAppProject>('projects', uid, 40);
export const fetchCustomerTransactions = (uid: string) => listByUser<Transaction>('transactions', uid, 60);
export const fetchCustomerLedger = (uid: string) => listByUser<CreditLedgerEntry>('credit_ledger', uid, 80);
export const fetchCustomerTickets = (uid: string) => listByUser<SupportTicket>('tickets', uid, 50);
export const fetchCustomerSocialRequests = (uid: string) => listByUser<SocialRequest>('social_requests', uid, 50);
export const fetchCustomerRefunds = (uid: string) => listByUser<RefundRequest>('refunds', uid, 30);

export async function fetchCustomerWallet(uid: string): Promise<CreditWallet> {
  const safeUid = sanitizeId(uid);
  try {
    const snap = await getDoc(doc(db, 'credit_wallets', safeUid));
    if (snap.exists()) return snap.data() as CreditWallet;
    return { userId: safeUid, availableCredits: 0, usedCredits: 0, totalEarnedCredits: 0 };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `credit_wallets/${safeUid}`);
  }
}

export async function fetchUserNotifications(uid: string): Promise<Notification[]> {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', sanitizeId(uid)),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Notification);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'notifications');
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', sanitizeId(id)), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function fetchThreadMessages(threadId: string, userId: string): Promise<Message[]> {
  try {
    const q = query(
      collection(db, 'messages'),
      where('userId', '==', sanitizeId(userId)),
      where('threadId', '==', sanitizeId(threadId)),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Message);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'messages');
  }
}

export async function fetchCustomerMessages(userId: string): Promise<Message[]> {
  return listByUser<Message>('messages', userId, 100);
}

// --- Coupon Validation ---
export async function validateCoupon(
  code: string,
  orderAmountInr: number,
  planId?: string
): Promise<{ valid: boolean; coupon?: Coupon; discountInr: number; reason?: string }> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return { valid: false, discountInr: 0, reason: 'Enter a coupon code.' };
  try {
    const q = query(collection(db, 'coupons'), where('code', '==', cleanCode), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return { valid: false, discountInr: 0, reason: 'Coupon not found.' };
    const coupon = snap.docs[0].data() as Coupon;
    if (!coupon.active) return { valid: false, discountInr: 0, reason: 'Coupon is inactive.' };
    if (coupon.expiryDate && new Date(coupon.expiryDate).getTime() < Date.now()) {
      return { valid: false, discountInr: 0, reason: 'Coupon has expired.' };
    }
    if (coupon.usedCount >= coupon.maxUses) {
      return { valid: false, discountInr: 0, reason: 'Coupon usage limit reached.' };
    }
    if (orderAmountInr < coupon.minOrderInr) {
      return {
        valid: false,
        discountInr: 0,
        reason: `Minimum order value of ₹${coupon.minOrderInr} required.`,
      };
    }
    if (planId && coupon.eligiblePlanIds && coupon.eligiblePlanIds.length > 0 && !coupon.eligiblePlanIds.includes(planId)) {
      return { valid: false, discountInr: 0, reason: 'Coupon does not apply to this plan.' };
    }
    const rawDiscount =
      coupon.discountType === 'percent'
        ? Math.round((orderAmountInr * coupon.discountValue) / 100)
        : coupon.discountValue;
    const discountInr = Math.min(orderAmountInr, Math.max(0, rawDiscount));
    return { valid: true, coupon, discountInr };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'coupons');
  }
}

// --- Duplicate Payment & Failure Logging Helpers ---
async function assertNoDuplicateRazorpayPayment(uid: string, razorpayPaymentId?: string): Promise<void> {
  const cleanPayId = (razorpayPaymentId || '').trim();
  if (!cleanPayId) return;
  const snap = await getDocs(
    query(collection(db, 'transactions'), where('userId', '==', sanitizeId(uid)), limit(100))
  );
  const duplicate = snap.docs.find((d) => {
    const t = d.data() as Transaction;
    return t.status === 'verified' && t.razorpayPaymentId === cleanPayId;
  });
  if (duplicate) {
    throw new Error(`Payment ${cleanPayId} has already been verified and applied.`);
  }
}

export async function recordFailedTransaction(params: {
  userId: string;
  userEmail: string;
  userName: string;
  purpose: Transaction['purpose'];
  referenceId: string;
  amountInr: number;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
}): Promise<void> {
  const id = makeId('txn');
  try {
    await setDoc(doc(db, 'transactions', id), {
      id,
      userId: sanitizeId(params.userId),
      userEmail: clip(params.userEmail, MAX_LEN.email),
      userName: clip(params.userName, MAX_LEN.displayName),
      purpose: params.purpose,
      referenceId: clip(params.referenceId, MAX_LEN.id) || 'checkout',
      amountInr: Math.max(0, params.amountInr),
      currency: 'INR',
      gateway: 'razorpay',
      razorpayOrderId: clip(params.razorpayOrderId || '', 128),
      razorpayPaymentId: clip(params.razorpayPaymentId || '', 128),
      status: 'failed',
      receiptNumber: `FAIL-${Date.now().toString().slice(-6)}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal logging
  }
}

// --- Membership Purchase / Upgrade / Downgrade / Renewal ---
export async function activateMembershipWithPayment(params: {
  userId: string;
  userEmail: string;
  userName: string;
  plan: MembershipPlan;
  actionType: 'purchase' | 'upgrade' | 'downgrade' | 'renewal';
  amountPaidInr: number;
  discountInr?: number;
  coupon?: Coupon;
  gateway: 'razorpay' | 'manual';
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  verificationToken?: string;
}): Promise<{ membershipId: string; transactionId: string; pendingManual: boolean }> {
  const uid = sanitizeId(params.userId);
  const membershipId = makeId('mem');
  const transactionId = makeId('txn');
  const ledgerId = makeId('led');
  const receiptNumber = `MDC-${Date.now().toString().slice(-6)}`;
  const isManualPending = params.gateway === 'manual';

  const startDate = new Date();
  let expiryAnchorMs = startDate.getTime();

  try {
    if (params.gateway === 'razorpay') {
      await assertNoDuplicateRazorpayPayment(uid, params.razorpayPaymentId);
    }

    // Expire previous active memberships and preserve remaining validity on renewals
    if (!isManualPending) {
      const existingSnap = await getDocs(
        query(collection(db, 'memberships'), where('userId', '==', uid), limit(30))
      );
      for (const d of existingSnap.docs) {
        const mem = d.data() as Membership;
        if (mem.status === 'active') {
          if (params.actionType === 'renewal' && mem.expiryDate) {
            const memExpMs = new Date(mem.expiryDate).getTime();
            if (Number.isFinite(memExpMs) && memExpMs > expiryAnchorMs) {
              expiryAnchorMs = memExpMs;
            }
          }
          await updateDoc(doc(db, 'memberships', mem.id), {
            status: 'expired',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    const expiryDate = new Date(expiryAnchorMs + params.plan.durationDays * 86400_000);

    await setDoc(doc(db, 'transactions', transactionId), {
      id: transactionId,
      userId: uid,
      userEmail: clip(params.userEmail, MAX_LEN.email),
      userName: clip(params.userName, MAX_LEN.displayName),
      purpose: 'membership',
      referenceId: membershipId,
      amountInr: Math.max(0, params.amountPaidInr),
      discountInr: Math.max(0, params.discountInr || 0),
      couponCode: clip(params.coupon?.code || '', 40),
      currency: 'INR',
      gateway: params.gateway,
      razorpayOrderId: clip(params.razorpayOrderId || '', 128),
      razorpayPaymentId: clip(params.razorpayPaymentId || '', 128),
      verificationToken: clip(params.verificationToken || '', 256),
      status: isManualPending ? 'pending_manual' : 'verified',
      receiptNumber,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'memberships', membershipId), {
      id: membershipId,
      userId: uid,
      userEmail: clip(params.userEmail, MAX_LEN.email),
      userName: clip(params.userName, MAX_LEN.displayName),
      planId: sanitizeId(params.plan.id),
      planName: clip(params.plan.name, 80),
      status: isManualPending ? 'pending' : 'active',
      pricePaidInr: Math.max(0, params.amountPaidInr),
      creditsGranted: params.plan.creditsIncluded,
      startDate: startDate.toISOString(),
      expiryDate: expiryDate.toISOString(),
      transactionId,
      actionType: params.actionType,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (!isManualPending && params.plan.creditsIncluded > 0) {
      await runTransaction(db, async (tx) => {
        const walletRef = doc(db, 'credit_wallets', uid);
        const wSnap = await tx.get(walletRef);
        const current = wSnap.exists()
          ? (wSnap.data() as CreditWallet)
          : { userId: uid, availableCredits: 0, usedCredits: 0, totalEarnedCredits: 0 };
        const nextAvail = current.availableCredits + params.plan.creditsIncluded;
        const nextEarned = current.totalEarnedCredits + params.plan.creditsIncluded;
        tx.set(walletRef, {
          userId: uid,
          availableCredits: nextAvail,
          usedCredits: current.usedCredits,
          totalEarnedCredits: nextEarned,
          expiryDate: expiryDate.toISOString(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'credit_ledger', ledgerId), {
          id: ledgerId,
          userId: uid,
          type: 'credit_grant',
          amount: params.plan.creditsIncluded,
          balanceAfter: nextAvail,
          referenceType: 'membership',
          referenceId: membershipId,
          idempotencyKey: `mem_${membershipId}`,
          description: `${params.plan.name} membership (${params.actionType}) credit allocation`,
          actorUid: uid,
          createdAt: serverTimestamp(),
        });
      });
    }

    if (params.coupon) {
      await updateDoc(doc(db, 'coupons', params.coupon.id), {
        usedCount: params.coupon.usedCount + 1,
        updatedAt: serverTimestamp(),
      });
    }

    await createNotification({
      recipientUid: uid,
      recipientRole: 'customer',
      title: isManualPending ? 'Manual Membership Payment Submitted' : `${params.plan.name} Membership Activated`,
      body: isManualPending
        ? `Your manual payment reference for ${params.plan.name} is awaiting admin verification.`
        : `Your ${params.plan.name} plan is active with ${params.plan.creditsIncluded} service credits.`,
      category: 'membership',
    });

    mirrorDoc('transactions', transactionId, 'transactions');
    mirrorDoc('memberships', membershipId, 'memberships');
    if (!isManualPending && params.plan.creditsIncluded > 0) {
      mirrorDoc('credit_wallets', uid, 'creditWallets');
      mirrorDoc('credit_ledger', ledgerId, 'creditLedger');
    }
    if (!isManualPending && params.userEmail) {
      void dispatchNotification({
        recipientEmail: params.userEmail,
        subject: `Receipt ${receiptNumber}: ${params.plan.name} Membership Activated`,
        body: `Hi ${params.userName}, your ${params.plan.name} membership (${params.actionType}) is active until ${expiryDate.toDateString()}. Amount: ₹${params.amountPaidInr}. Credits allocated: ${params.plan.creditsIncluded}.`,
        templateName: 'membership_activated',
      });
    }

    return { membershipId, transactionId, pendingManual: isManualPending };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'memberships');
  }
}

export async function cancelCustomerMembership(membershipId: string): Promise<void> {
  const safeId = sanitizeId(membershipId);
  try {
    await updateDoc(doc(db, 'memberships', safeId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('memberships', safeId, 'memberships');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `memberships/${membershipId}`);
  }
}

// --- Service Order Creation (with Duplicate Deduction Protection) ---
export async function submitServiceOrder(params: {
  userId: string;
  userName: string;
  userEmail: string;
  service: ServiceItem;
  requirements: string;
  referenceLinks?: string;
  paymentMethod: 'credits' | 'razorpay' | 'manual' | 'pending';
  requestNonce: string;
  amountPaidInr?: number;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  verificationToken?: string;
}): Promise<{ orderId: string; orderNumber: string }> {
  const uid = sanitizeId(params.userId);
  const nonce = sanitizeId(params.requestNonce);

  // Prevent duplicate submission with same requestNonce (single-field index safe)
  try {
    const existing = await getDocs(
      query(collection(db, 'orders'), where('userId', '==', uid), limit(100))
    );
    const matched = existing.docs
      .map((d) => d.data() as ServiceOrder)
      .find((ord) => ord.requestNonce === nonce);
    if (matched) {
      return { orderId: matched.id, orderNumber: matched.orderNumber };
    }
  } catch {
    // Proceed cleanly
  }

  const orderId = sanitizeId(`ord_${nonce}`);
  const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
  const transactionId =
    params.paymentMethod === 'razorpay' || params.paymentMethod === 'manual' ? makeId('txn') : '';
  const ledgerId = sanitizeId(`led_${nonce}`);

  try {
    if (params.paymentMethod === 'razorpay') {
      await assertNoDuplicateRazorpayPayment(uid, params.razorpayPaymentId);
    }

    if (params.paymentMethod === 'credits') {
      if (params.service.creditCost <= 0) {
        throw new Error('This service requires a custom quotation or INR checkout.');
      }
      // Check idempotency key in credit_ledger using single-field index
      const ledSnap = await getDocs(
        query(collection(db, 'credit_ledger'), where('userId', '==', uid), limit(120))
      );
      const alreadyDeducted = ledSnap.docs.some(
        (d) => (d.data() as CreditLedgerEntry).idempotencyKey === nonce
      );
      if (!alreadyDeducted) {
        await runTransaction(db, async (tx) => {
          const walletRef = doc(db, 'credit_wallets', uid);
          const wSnap = await tx.get(walletRef);
          if (!wSnap.exists()) {
            throw new Error('Credit wallet not initialized.');
          }
          const wallet = wSnap.data() as CreditWallet;
          if (wallet.expiryDate && new Date(wallet.expiryDate).getTime() < Date.now()) {
            throw new Error('Your service credits have expired. Renew your membership to continue using credits.');
          }
          if (wallet.availableCredits < params.service.creditCost) {
            throw new Error(
              `Insufficient credits (${wallet.availableCredits} available, ${params.service.creditCost} required).`
            );
          }
          const ledgerRef = doc(db, 'credit_ledger', ledgerId);
          const existingLedSnap = await tx.get(ledgerRef);
          if (existingLedSnap.exists()) {
            return;
          }
          const nextAvail = wallet.availableCredits - params.service.creditCost;
          const nextUsed = wallet.usedCredits + params.service.creditCost;
          tx.update(walletRef, {
            availableCredits: nextAvail,
            usedCredits: nextUsed,
            updatedAt: serverTimestamp(),
          });
          tx.set(ledgerRef, {
            id: ledgerId,
            userId: uid,
            type: 'service_deduction',
            amount: -params.service.creditCost,
            balanceAfter: nextAvail,
            referenceType: 'order',
            referenceId: orderId,
            idempotencyKey: nonce,
            description: `Service order ${orderNumber}: ${params.service.name}`,
            actorUid: uid,
            createdAt: serverTimestamp(),
          });
        });
      }
    }

    if (params.paymentMethod === 'razorpay' || params.paymentMethod === 'manual') {
      await setDoc(doc(db, 'transactions', transactionId), {
        id: transactionId,
        userId: uid,
        userEmail: clip(params.userEmail, MAX_LEN.email),
        userName: clip(params.userName, MAX_LEN.displayName),
        purpose: 'order',
        referenceId: orderId,
        amountInr: Math.max(0, params.amountPaidInr ?? params.service.priceInr),
        currency: 'INR',
        gateway: params.paymentMethod,
        razorpayOrderId: clip(params.razorpayOrderId || '', 128),
        razorpayPaymentId: clip(params.razorpayPaymentId || '', 128),
        verificationToken: clip(params.verificationToken || '', 256),
        status: params.paymentMethod === 'manual' ? 'pending_manual' : 'verified',
        receiptNumber: `MDC-${Date.now().toString().slice(-6)}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const initialStatus =
      params.paymentMethod === 'credits' || params.paymentMethod === 'razorpay'
        ? 'Confirmed'
        : params.paymentMethod === 'manual'
        ? 'Awaiting Payment'
        : 'Submitted';

    await setDoc(doc(db, 'orders', orderId), {
      id: orderId,
      orderNumber,
      userId: uid,
      userName: clip(params.userName, MAX_LEN.displayName),
      userEmail: clip(params.userEmail, MAX_LEN.email),
      serviceId: sanitizeId(params.service.id),
      serviceName: clip(params.service.name, 140),
      categoryName: clip(params.service.categoryName, 100),
      status: initialStatus,
      requirements: clip(params.requirements, MAX_LEN.requirements),
      referenceLinks: clip(params.referenceLinks || '', 1000),
      quotationInr: params.service.priceInr,
      amountPaidInr:
        params.paymentMethod === 'razorpay'
          ? params.amountPaidInr ?? params.service.priceInr
          : 0,
      creditsUsed: params.paymentMethod === 'credits' ? params.service.creditCost : 0,
      paymentMethod: params.paymentMethod,
      transactionId,
      revisionCount: 0,
      maxRevisions: params.service.revisionLimit,
      deliverableUrls: [],
      requestNonce: nonce,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await createNotification({
      recipientUid: uid,
      recipientRole: 'customer',
      title: `Order ${orderNumber} ${initialStatus}`,
      body: `Your request for ${params.service.name} has been recorded.`,
      category: 'order',
    });

    mirrorDoc('orders', orderId, 'orders');
    if (transactionId) mirrorDoc('transactions', transactionId, 'transactions');
    if (params.paymentMethod === 'credits') {
      mirrorDoc('credit_wallets', uid, 'creditWallets');
      mirrorDoc('credit_ledger', ledgerId, 'creditLedger');
    }
    if (params.userEmail) {
      void dispatchNotification({
        recipientEmail: params.userEmail,
        subject: `Order ${orderNumber} (${initialStatus}) — ${params.service.name}`,
        body: `Hello ${params.userName}, your order ${orderNumber} for ${params.service.name} is recorded with status: ${initialStatus}.`,
        templateName: 'order_update',
      });
    }

    return { orderId, orderNumber };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Insufficient credits') ||
        error.message.includes('custom quotation') ||
        error.message.includes('expired') ||
        error.message.includes('already been verified'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
  }
}

export async function customerRequestOrderRevision(
  order: ServiceOrder,
  notes: string
): Promise<void> {
  if (order.revisionCount >= order.maxRevisions) {
    throw new Error('Maximum revision limit reached for this service order.');
  }
  try {
    await updateDoc(doc(db, 'orders', order.id), {
      status: 'Revision Requested',
      revisionCount: order.revisionCount + 1,
      revisionNotes: clip(notes, MAX_LEN.notes),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('orders', order.id, 'orders');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }
}

export async function customerConfirmOrderComplete(orderId: string): Promise<void> {
  const safeId = sanitizeId(orderId);
  try {
    await updateDoc(doc(db, 'orders', safeId), {
      status: 'Completed',
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('orders', safeId, 'orders');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function customerPayQuotedOrder(params: {
  order: ServiceOrder;
  paymentMethod: 'razorpay' | 'credits' | 'manual';
  amountPaidInr: number;
  creditCost?: number;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  verificationToken?: string;
}): Promise<void> {
  const { order } = params;
  const uid = sanitizeId(order.userId);
  const transactionId = params.paymentMethod === 'credits' ? '' : makeId('txn');
  const ledgerId = sanitizeId(`led_q_${order.id}_${Date.now().toString(36)}`);
  const usedCredits = params.paymentMethod === 'credits' ? Math.max(1, params.creditCost || 0) : 0;

  try {
    if (params.paymentMethod === 'razorpay') {
      await assertNoDuplicateRazorpayPayment(uid, params.razorpayPaymentId);
    }

    if (params.paymentMethod === 'credits') {
      if (usedCredits <= 0) {
        throw new Error('This quoted order cannot be settled with credits.');
      }
      await runTransaction(db, async (tx) => {
        const walletRef = doc(db, 'credit_wallets', uid);
        const wSnap = await tx.get(walletRef);
        if (!wSnap.exists()) throw new Error('Credit wallet not initialized.');
        const wallet = wSnap.data() as CreditWallet;
        if (wallet.expiryDate && new Date(wallet.expiryDate).getTime() < Date.now()) {
          throw new Error('Your service credits have expired. Renew your membership to continue.');
        }
        if (wallet.availableCredits < usedCredits) {
          throw new Error(
            `Insufficient credits (${wallet.availableCredits} available, ${usedCredits} required).`
          );
        }
        const nextAvail = wallet.availableCredits - usedCredits;
        tx.update(walletRef, {
          availableCredits: nextAvail,
          usedCredits: wallet.usedCredits + usedCredits,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'credit_ledger', ledgerId), {
          id: ledgerId,
          userId: uid,
          type: 'service_deduction',
          amount: -usedCredits,
          balanceAfter: nextAvail,
          referenceType: 'order',
          referenceId: order.id,
          idempotencyKey: ledgerId,
          description: `Quoted order ${order.orderNumber}: ${order.serviceName}`,
          actorUid: uid,
          createdAt: serverTimestamp(),
        });
      });
    }

    if (params.paymentMethod === 'razorpay' || params.paymentMethod === 'manual') {
      await setDoc(doc(db, 'transactions', transactionId), {
        id: transactionId,
        userId: uid,
        userEmail: clip(order.userEmail || '', MAX_LEN.email),
        userName: clip(order.userName || '', MAX_LEN.displayName),
        purpose: 'order',
        referenceId: order.id,
        amountInr: Math.max(0, params.amountPaidInr),
        currency: 'INR',
        gateway: params.paymentMethod,
        razorpayOrderId: clip(params.razorpayOrderId || '', 128),
        razorpayPaymentId: clip(params.razorpayPaymentId || '', 128),
        verificationToken: clip(params.verificationToken || '', 256),
        status: params.paymentMethod === 'manual' ? 'pending_manual' : 'verified',
        receiptNumber: `MDC-${Date.now().toString().slice(-6)}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'orders', order.id), {
      status:
        params.paymentMethod === 'razorpay' || params.paymentMethod === 'credits'
          ? 'Confirmed'
          : 'Awaiting Payment',
      paymentMethod: params.paymentMethod,
      amountPaidInr: params.paymentMethod === 'razorpay' ? params.amountPaidInr : 0,
      creditsUsed: params.paymentMethod === 'credits' ? usedCredits : order.creditsUsed || 0,
      transactionId,
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('orders', order.id, 'orders');
    if (transactionId) mirrorDoc('transactions', transactionId, 'transactions');
    if (params.paymentMethod === 'credits') {
      mirrorDoc('credit_wallets', uid, 'creditWallets');
      mirrorDoc('credit_ledger', ledgerId, 'creditLedger');
    }
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Insufficient credits') ||
        error.message.includes('expired') ||
        error.message.includes('already been verified'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }
}

// --- Website & App Projects ---
export async function submitWebAppProject(params: {
  userId: string;
  userName: string;
  userEmail: string;
  title: string;
  projectType: string;
  description: string;
  budgetRange: string;
  referenceLinks?: string;
}): Promise<{ projectId: string; projectNumber: string }> {
  const uid = sanitizeId(params.userId);
  const projectId = makeId('prj');
  const projectNumber = `PRJ-${Date.now().toString().slice(-6)}`;
  try {
    await setDoc(doc(db, 'projects', projectId), {
      id: projectId,
      projectNumber,
      userId: uid,
      userName: clip(params.userName, MAX_LEN.displayName),
      userEmail: clip(params.userEmail, MAX_LEN.email),
      title: clip(params.title, 160),
      projectType: clip(params.projectType, 100),
      description: clip(params.description, MAX_LEN.longDescription),
      budgetRange: clip(params.budgetRange, 80),
      referenceLinks: clip(params.referenceLinks || '', 1000),
      quotationInr: 0,
      amountPaidInr: 0,
      status: 'Submitted',
      milestones: [],
      revisionCount: 0,
      finalDeliveryUrls: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await createNotification({
      recipientUid: uid,
      recipientRole: 'customer',
      title: `Project Brief ${projectNumber} Submitted`,
      body: `We received "${params.title}". Our engineering team will review and prepare a quotation.`,
      category: 'project',
    });
    mirrorDoc('projects', projectId, 'projects');
    return { projectId, projectNumber };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}`);
  }
}

export async function customerPayProjectQuotation(params: {
  project: WebAppProject;
  gateway?: 'razorpay' | 'manual';
  amountPaidInr?: number;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  verificationToken: string;
}): Promise<void> {
  const { project } = params;
  const uid = sanitizeId(project.userId);
  const transactionId = makeId('txn');
  const gateway = params.gateway || 'razorpay';
  const amount = params.amountPaidInr ?? (project.quotationInr || 0);
  try {
    if (gateway === 'razorpay') {
      await assertNoDuplicateRazorpayPayment(uid, params.razorpayPaymentId);
    }
    await setDoc(doc(db, 'transactions', transactionId), {
      id: transactionId,
      userId: uid,
      userEmail: clip(project.userEmail || '', MAX_LEN.email),
      userName: clip(project.userName || '', MAX_LEN.displayName),
      purpose: 'project',
      referenceId: project.id,
      amountInr: amount,
      currency: 'INR',
      gateway,
      razorpayOrderId: clip(params.razorpayOrderId, 128),
      razorpayPaymentId: clip(params.razorpayPaymentId, 128),
      verificationToken: clip(params.verificationToken, 256),
      status: gateway === 'manual' ? 'pending_manual' : 'verified',
      receiptNumber: `MDC-${Date.now().toString().slice(-6)}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'projects', project.id), {
      status: gateway === 'manual' ? 'Awaiting Payment' : 'Confirmed',
      amountPaidInr: gateway === 'manual' ? 0 : project.quotationInr || amount,
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('transactions', transactionId, 'transactions');
    mirrorDoc('projects', project.id, 'projects');
  } catch (error) {
    if (error instanceof Error && error.message.includes('already been verified')) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `projects/${project.id}`);
  }
}

export async function customerRequestProjectRevision(
  project: WebAppProject,
  notes: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'projects', project.id), {
      status: 'Revision Requested',
      revisionCount: (project.revisionCount || 0) + 1,
      feedbackNotes: clip(notes, MAX_LEN.notes),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('projects', project.id, 'projects');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${project.id}`);
  }
}

export async function customerConfirmProjectComplete(projectId: string): Promise<void> {
  const safeId = sanitizeId(projectId);
  try {
    await updateDoc(doc(db, 'projects', safeId), {
      status: 'Completed',
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('projects', safeId, 'projects');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
  }
}

// --- Social Media Requests ---
export async function submitSocialRequest(params: {
  userId: string;
  userName: string;
  platform: SocialRequest['platform'];
  requestType: SocialRequest['requestType'];
  title: string;
  brief: string;
  scheduledDate?: string;
}): Promise<string> {
  const id = makeId('soc');
  try {
    await setDoc(doc(db, 'social_requests', id), {
      id,
      userId: sanitizeId(params.userId),
      userName: clip(params.userName, MAX_LEN.displayName),
      platform: params.platform,
      requestType: params.requestType,
      title: clip(params.title, 160),
      brief: clip(params.brief, 2000),
      scheduledDate: clip(params.scheduledDate || '', 40),
      status: 'Requested',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('social_requests', id, 'socialRequests');
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `social_requests/${id}`);
  }
}

export async function customerApproveSocialItem(
  id: string,
  decision: 'Approved' | 'Changes Requested'
): Promise<void> {
  const safeId = sanitizeId(id);
  try {
    await updateDoc(doc(db, 'social_requests', safeId), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('social_requests', safeId, 'socialRequests');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `social_requests/${id}`);
  }
}

// --- Support Tickets & Messages ---
export async function submitSupportTicket(params: {
  userId: string;
  userName: string;
  userEmail: string;
  category: string;
  subject: string;
  description: string;
  priority: SupportTicket['priority'];
}): Promise<{ ticketId: string; ticketNumber: string }> {
  const uid = sanitizeId(params.userId);
  const ticketId = makeId('tkt');
  const ticketNumber = `TKT-${Date.now().toString().slice(-6)}`;
  try {
    await setDoc(doc(db, 'tickets', ticketId), {
      id: ticketId,
      ticketNumber,
      userId: uid,
      userName: clip(params.userName, MAX_LEN.displayName),
      userEmail: clip(params.userEmail, MAX_LEN.email),
      category: clip(params.category, 80),
      subject: clip(params.subject, 200),
      description: clip(params.description, 4000),
      priority: params.priority,
      status: 'Open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('tickets', ticketId, 'tickets');
    await sendThreadMessage({
      threadType: 'ticket',
      threadId: ticketId,
      userId: uid,
      senderUid: uid,
      senderName: params.userName,
      senderRole: 'customer',
      body: params.description,
      channel: 'portal',
    });
    return { ticketId, ticketNumber };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tickets/${ticketId}`);
  }
}

export async function customerCloseTicket(ticketId: string): Promise<void> {
  const safeId = sanitizeId(ticketId);
  try {
    await updateDoc(doc(db, 'tickets', safeId), {
      status: 'Closed',
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('tickets', safeId, 'tickets');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tickets/${ticketId}`);
  }
}

export async function sendThreadMessage(params: {
  threadType: Message['threadType'];
  threadId: string;
  userId: string;
  senderUid: string;
  senderName: string;
  senderRole: Message['senderRole'];
  body: string;
  channel: Message['channel'];
  deliveryStatus?: string;
  templateName?: string;
}): Promise<void> {
  const id = makeId('msg');
  try {
    await setDoc(doc(db, 'messages', id), {
      id,
      threadType: params.threadType,
      threadId: sanitizeId(params.threadId),
      userId: sanitizeId(params.userId),
      senderUid: sanitizeId(params.senderUid),
      senderName: clip(params.senderName, 120),
      senderRole: params.senderRole,
      body: clip(params.body, 4000),
      channel: params.channel,
      deliveryStatus: clip(params.deliveryStatus || 'Delivered', 40),
      templateName: clip(params.templateName || '', 120),
      createdAt: serverTimestamp(),
    });
    mirrorDoc('messages', id, 'messages');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `messages/${id}`);
  }
}

// --- Refund Requests & Reviews ---
export async function submitRefundRequest(params: {
  userId: string;
  userEmail: string;
  transaction: Transaction;
  reason: string;
}): Promise<string> {
  const uid = sanitizeId(params.userId);
  if (params.transaction.status !== 'verified' || params.transaction.amountInr <= 0) {
    throw new Error('Only verified non-zero transactions are eligible for a refund request.');
  }
  const existingSnap = await getDocs(
    query(collection(db, 'refunds'), where('userId', '==', uid), limit(50))
  );
  const existingReq = existingSnap.docs
    .map((d) => d.data() as RefundRequest)
    .find(
      (r) =>
        r.transactionId === params.transaction.id &&
        ['requested', 'approved', 'processed'].includes(r.status)
    );
  if (existingReq) {
    throw new Error(`A refund request (${existingReq.status}) already exists for this transaction.`);
  }

  const id = makeId('ref');
  try {
    await setDoc(doc(db, 'refunds', id), {
      id,
      userId: uid,
      userEmail: clip(params.userEmail, MAX_LEN.email),
      transactionId: params.transaction.id,
      referenceType: params.transaction.purpose === 'credit_topup' ? 'order' : params.transaction.purpose,
      referenceId: params.transaction.referenceId,
      amountInr: params.transaction.amountInr,
      creditsToRestore: 0,
      reason: clip(params.reason, 1000),
      status: 'requested',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('refunds', id, 'refunds');
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `refunds/${id}`);
  }
}

export async function submitServiceReview(params: {
  userId: string;
  userName: string;
  serviceId: string;
  orderId: string;
  rating: number;
  comment: string;
}): Promise<void> {
  const id = makeId('rev');
  try {
    await setDoc(doc(db, 'reviews', id), {
      id,
      userId: sanitizeId(params.userId),
      userName: clip(params.userName, 120),
      serviceId: sanitizeId(params.serviceId),
      orderId: sanitizeId(params.orderId),
      rating: Math.min(5, Math.max(1, Math.round(params.rating))),
      comment: clip(params.comment, 1000),
      approved: true,
      createdAt: serverTimestamp(),
    });
    mirrorDoc('reviews', id, 'reviews');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reviews/${id}`);
  }
}

// --- File Upload Validation & Storage Metadata ---
const ALLOWED_MIME_PREFIXES = ['image/', 'application/pdf', 'text/plain', 'application/zip', 'application/x-zip-compressed'];

export async function uploadAttachment(params: {
  ownerId: string;
  contextType: FileAsset['contextType'];
  contextId: string;
  file: File;
}): Promise<FileAsset> {
  const maxBytes = 10 * 1024 * 1024;
  if (params.file.size > maxBytes) {
    throw new Error('File exceeds the 10 MB upload limit.');
  }
  const allowed = ALLOWED_MIME_PREFIXES.some((p) => params.file.type.startsWith(p) || params.file.type === p);
  if (!allowed && params.file.type) {
    throw new Error('Unsupported file type. Upload images, PDF, TXT, or ZIP archives.');
  }

  const fileId = makeId('fil');
  const cleanName = params.file.name.replace(/[^a-zA-Z0-9._\-]/g, '_').slice(0, 120);
  const storagePath = `uploads/${sanitizeId(params.ownerId)}/${params.contextType}/${sanitizeId(params.contextId)}/${fileId}_${cleanName}`;

  let downloadUrl = '';
  try {
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, params.file);
    downloadUrl = await getDownloadURL(storageRef);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Storage upload unavailable (${msg}). You can share a reference URL instead.`);
  }

  const record: FileAsset = {
    id: fileId,
    ownerId: sanitizeId(params.ownerId),
    contextType: params.contextType,
    contextId: sanitizeId(params.contextId),
    fileName: cleanName,
    mimeType: params.file.type || 'application/octet-stream',
    sizeBytes: params.file.size,
    storagePath,
    downloadUrl,
  };

  try {
    await setDoc(doc(db, 'files', fileId), {
      ...record,
      createdAt: serverTimestamp(),
    });
    mirrorDoc('files', fileId, 'files');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `files/${fileId}`);
  }

  return record;
}

export async function registerExternalFileLink(params: {
  ownerId: string;
  contextType: FileAsset['contextType'];
  contextId: string;
  fileName: string;
  url: string;
}): Promise<FileAsset> {
  const parsed = new URL(params.url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Attachment URL must use http or https.');
  }
  const fileId = makeId('fil');
  const record: FileAsset = {
    id: fileId,
    ownerId: sanitizeId(params.ownerId),
    contextType: params.contextType,
    contextId: sanitizeId(params.contextId),
    fileName: clip(params.fileName, 200) || 'External Attachment',
    mimeType: 'text/uri-list',
    sizeBytes: 0,
    downloadUrl: clip(params.url, MAX_LEN.longUrl),
  };
  try {
    await setDoc(doc(db, 'files', fileId), {
      ...record,
      createdAt: serverTimestamp(),
    });
    mirrorDoc('files', fileId, 'files');
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `files/${fileId}`);
  }
}

export async function fetchFilesForContext(ownerId: string, contextId: string): Promise<FileAsset[]> {
  try {
    const q = query(
      collection(db, 'files'),
      where('ownerId', '==', sanitizeId(ownerId)),
      limit(60)
    );
    const snap = await getDocs(q);
    const targetContext = sanitizeId(contextId);
    return snap.docs.map((d) => d.data() as FileAsset).filter((f) => f.contextId === targetContext);
  } catch {
    return [];
  }
}

export async function adminFetchFilesForContext(contextId: string): Promise<FileAsset[]> {
  try {
    const q = query(
      collection(db, 'files'),
      where('contextId', '==', sanitizeId(contextId)),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FileAsset);
  } catch {
    return [];
  }
}

// --- Admin / Staff Workspace Queries & Mutations ---
async function adminList<T>(col: string, maxRows = 80, extra?: QueryConstraint[]): Promise<T[]> {
  try {
    const q = query(collection(db, col), ...(extra || []), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, col);
  }
}

export const adminFetchUsers = () => adminList<UserProfile>('users', 100);
export async function adminFetchMemberships(): Promise<Membership[]> {
  const list = await adminList<Membership>('memberships', 100);
  const now = Date.now();
  let updatedCount = 0;
  for (const m of list) {
    if (m.status === 'active' && m.expiryDate && new Date(m.expiryDate).getTime() < now && updatedCount < 15) {
      try {
        await updateDoc(doc(db, 'memberships', m.id), {
          status: 'expired',
          updatedAt: serverTimestamp(),
        });
        m.status = 'expired';
        updatedCount += 1;
      } catch {
        // Non-fatal
      }
    }
  }
  return list;
}
export const adminFetchOrders = () => adminList<ServiceOrder>('orders', 100);
export const adminFetchProjects = () => adminList<WebAppProject>('projects', 100);
export const adminFetchTransactions = () => adminList<Transaction>('transactions', 100);
export const adminFetchRefunds = () => adminList<RefundRequest>('refunds', 80);
export const adminFetchTickets = () => adminList<SupportTicket>('tickets', 100);
export const adminFetchCoupons = () => adminList<Coupon>('coupons', 50);
export const adminFetchStaff = () => adminList<StaffMember>('staff', 50);
export const adminFetchAdmins = () => adminList<AdminMember>('admins', 30);
export const adminFetchAuditLogs = () => adminList<AuditLog>('audit_logs', 100);
export const adminFetchSocialRequests = () => adminList<SocialRequest>('social_requests', 80);
export const adminFetchMessages = () => adminList<Message>('messages', 120);
export const adminFetchWallets = () => adminList<CreditWallet>('credit_wallets', 100);

export async function adminFetchFullExportSnapshot(): Promise<Record<string, unknown[]>> {
  const safeFetch = async (col: string, maxRows = 200) => {
    try {
      const snap = await getDocs(query(collection(db, col), limit(maxRows)));
      return snap.docs.map((d) => ({ ...d.data(), id: d.data().id || d.id }));
    } catch {
      return [];
    }
  };
  const [
    usersList,
    adminsList,
    staffList,
    plansList,
    membershipsList,
    categoriesList,
    servicesList,
    ordersList,
    projectsList,
    transactionsList,
    refundsList,
    walletsList,
    ledgerList,
    ticketsList,
    messagesList,
    notificationsList,
    filesList,
    couponsList,
    reviewsList,
    auditList,
    socialList,
    settingsList,
  ] = await Promise.all([
    safeFetch('users'),
    safeFetch('admins', 50),
    safeFetch('staff', 50),
    safeFetch('plans', 50),
    safeFetch('memberships'),
    safeFetch('categories', 50),
    safeFetch('services', 100),
    safeFetch('orders'),
    safeFetch('projects'),
    safeFetch('transactions'),
    safeFetch('refunds'),
    safeFetch('credit_wallets'),
    safeFetch('credit_ledger', 300),
    safeFetch('tickets'),
    safeFetch('messages', 300),
    safeFetch('notifications', 300),
    safeFetch('files', 200),
    safeFetch('coupons', 100),
    safeFetch('reviews', 100),
    safeFetch('audit_logs', 300),
    safeFetch('social_requests'),
    safeFetch('settings', 10),
  ]);

  return {
    users: usersList,
    admins: adminsList,
    staff: staffList,
    plans: plansList,
    memberships: membershipsList,
    categories: categoriesList,
    services: servicesList,
    orders: ordersList,
    projects: projectsList,
    transactions: transactionsList,
    refunds: refundsList,
    creditWallets: walletsList,
    creditLedger: ledgerList,
    tickets: ticketsList,
    messages: messagesList,
    notifications: notificationsList,
    files: filesList,
    coupons: couponsList,
    reviews: reviewsList,
    auditLogs: auditList,
    socialRequests: socialList,
    settings: settingsList,
  };
}

export async function adminSavePlan(plan: MembershipPlan): Promise<void> {
  const id = sanitizeId(plan.id || makeId('pln'));
  try {
    const existing = await getDoc(doc(db, 'plans', id));
    await setDoc(doc(db, 'plans', id), {
      ...plan,
      id,
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('plans', id, 'plans');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `plans/${id}`);
  }
}

export async function adminSaveCategory(category: ServiceCategory): Promise<void> {
  const id = sanitizeId(category.id || makeId('cat'));
  try {
    const existing = await getDoc(doc(db, 'categories', id));
    await setDoc(doc(db, 'categories', id), {
      ...category,
      id,
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('categories', id, 'categories');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `categories/${id}`);
  }
}

export async function adminSaveService(service: ServiceItem): Promise<void> {
  const id = sanitizeId(service.id || makeId('svc'));
  try {
    const existing = await getDoc(doc(db, 'services', id));
    await setDoc(doc(db, 'services', id), {
      ...service,
      id,
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('services', id, 'services');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `services/${id}`);
  }
}

export async function adminDeleteService(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'services', sanitizeId(id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `services/${id}`);
  }
}

export async function adminUpdateUserStatus(uid: string, status: 'active' | 'suspended'): Promise<void> {
  const safeUid = sanitizeId(uid);
  try {
    await updateDoc(doc(db, 'users', safeUid), {
      status,
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('users', safeUid, 'users');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function adminActivateOrExtendMembership(params: {
  userId: string;
  userEmail: string;
  userName: string;
  plan: MembershipPlan;
  days: number;
  actionType: 'admin_activation' | 'admin_extension';
  actorUid: string;
}): Promise<void> {
  const uid = sanitizeId(params.userId);
  const membershipId = makeId('mem');
  const start = new Date();
  let expiryAnchorMs = start.getTime();
  const ledgerId = makeId('led');

  try {
    // Supersede any existing active memberships and preserve remaining validity on extension
    const existingSnap = await getDocs(
      query(collection(db, 'memberships'), where('userId', '==', uid), limit(30))
    );
    for (const d of existingSnap.docs) {
      const mem = d.data() as Membership;
      if (mem.status === 'active') {
        if (params.actionType === 'admin_extension' && mem.expiryDate) {
          const memExpMs = new Date(mem.expiryDate).getTime();
          if (Number.isFinite(memExpMs) && memExpMs > expiryAnchorMs) {
            expiryAnchorMs = memExpMs;
          }
        }
        await updateDoc(doc(db, 'memberships', mem.id), {
          status: 'expired',
          updatedAt: serverTimestamp(),
        });
      }
    }

    const expiry = new Date(expiryAnchorMs + Math.max(1, params.days) * 86400_000);

    await setDoc(doc(db, 'memberships', membershipId), {
      id: membershipId,
      userId: uid,
      userEmail: clip(params.userEmail, MAX_LEN.email),
      userName: clip(params.userName, MAX_LEN.displayName),
      planId: sanitizeId(params.plan.id),
      planName: clip(params.plan.name, 80),
      status: 'active',
      pricePaidInr: 0,
      creditsGranted: params.plan.creditsIncluded,
      startDate: start.toISOString(),
      expiryDate: expiry.toISOString(),
      actionType: params.actionType,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (params.plan.creditsIncluded > 0) {
      await runTransaction(db, async (tx) => {
        const wRef = doc(db, 'credit_wallets', uid);
        const wSnap = await tx.get(wRef);
        const cur = wSnap.exists()
          ? (wSnap.data() as CreditWallet)
          : { userId: uid, availableCredits: 0, usedCredits: 0, totalEarnedCredits: 0 };
        const nextAvail = cur.availableCredits + params.plan.creditsIncluded;
        tx.set(wRef, {
          userId: uid,
          availableCredits: nextAvail,
          usedCredits: cur.usedCredits,
          totalEarnedCredits: cur.totalEarnedCredits + params.plan.creditsIncluded,
          expiryDate: expiry.toISOString(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'credit_ledger', ledgerId), {
          id: ledgerId,
          userId: uid,
          type: 'credit_grant',
          amount: params.plan.creditsIncluded,
          balanceAfter: nextAvail,
          referenceType: 'membership',
          referenceId: membershipId,
          idempotencyKey: `adm_mem_${membershipId}`,
          description: `Admin ${params.actionType} (${params.plan.name})`,
          actorUid: sanitizeId(params.actorUid),
          createdAt: serverTimestamp(),
        });
      });
      mirrorDoc('credit_wallets', uid, 'creditWallets');
      mirrorDoc('credit_ledger', ledgerId, 'creditLedger');
    }
    mirrorDoc('memberships', membershipId, 'memberships');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'memberships');
  }
}

export async function adminAdjustCredits(params: {
  userId: string;
  delta: number;
  reason: string;
  actorUid: string;
  type: 'admin_adjustment' | 'refund_credit';
}): Promise<void> {
  const uid = sanitizeId(params.userId);
  const ledgerId = makeId('led');
  try {
    await runTransaction(db, async (tx) => {
      const wRef = doc(db, 'credit_wallets', uid);
      const wSnap = await tx.get(wRef);
      const cur = wSnap.exists()
        ? (wSnap.data() as CreditWallet)
        : { userId: uid, availableCredits: 0, usedCredits: 0, totalEarnedCredits: 0 };
      const nextAvail = cur.availableCredits + params.delta;
      if (nextAvail < 0) {
        throw new Error('Credit adjustment would result in a negative balance.');
      }
      tx.set(wRef, {
        userId: uid,
        availableCredits: nextAvail,
        usedCredits: cur.usedCredits,
        totalEarnedCredits:
          params.delta > 0 ? cur.totalEarnedCredits + params.delta : cur.totalEarnedCredits,
        ...(cur.expiryDate ? { expiryDate: cur.expiryDate } : {}),
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'credit_ledger', ledgerId), {
        id: ledgerId,
        userId: uid,
        type: params.type,
        amount: params.delta,
        balanceAfter: nextAvail,
        referenceType: 'admin',
        referenceId: ledgerId,
        idempotencyKey: ledgerId,
        description: clip(params.reason, 300),
        actorUid: sanitizeId(params.actorUid),
        createdAt: serverTimestamp(),
      });
    });
    mirrorDoc('credit_wallets', uid, 'creditWallets');
    mirrorDoc('credit_ledger', ledgerId, 'creditLedger');
  } catch (error) {
    if (error instanceof Error && error.message.includes('negative balance')) throw error;
    handleFirestoreError(error, OperationType.WRITE, `credit_wallets/${uid}`);
  }
}

export async function adminUpdateOrder(
  orderId: string,
  updates: Partial<ServiceOrder>
): Promise<void> {
  const safeId = sanitizeId(orderId);
  try {
    await updateDoc(doc(db, 'orders', safeId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('orders', safeId, 'orders');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function adminUpdateProject(
  projectId: string,
  updates: Partial<WebAppProject>
): Promise<void> {
  const safeId = sanitizeId(projectId);
  try {
    await updateDoc(doc(db, 'projects', safeId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('projects', safeId, 'projects');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
  }
}

export async function adminVerifyManualTransaction(
  txn: Transaction,
  approve: boolean,
  actorUid?: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'transactions', txn.id), {
      status: approve ? 'verified' : 'failed',
      updatedAt: serverTimestamp(),
    });
    if (approve && txn.purpose === 'membership') {
      const memSnap = await getDoc(doc(db, 'memberships', txn.referenceId));
      if (memSnap.exists()) {
        const mem = memSnap.data() as Membership;
        // Supersede any existing active memberships for this user
        const existingSnap = await getDocs(
          query(collection(db, 'memberships'), where('userId', '==', mem.userId), limit(30))
        );
        for (const d of existingSnap.docs) {
          const oldMem = d.data() as Membership;
          if (oldMem.id !== mem.id && oldMem.status === 'active') {
            await updateDoc(doc(db, 'memberships', oldMem.id), {
              status: 'expired',
              updatedAt: serverTimestamp(),
            });
          }
        }
        await updateDoc(doc(db, 'memberships', mem.id), {
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        if (mem.creditsGranted > 0) {
          const ledgerId = makeId('led');
          await runTransaction(db, async (tx) => {
            const wRef = doc(db, 'credit_wallets', mem.userId);
            const wSnap = await tx.get(wRef);
            const cur = wSnap.exists()
              ? (wSnap.data() as CreditWallet)
              : { userId: mem.userId, availableCredits: 0, usedCredits: 0, totalEarnedCredits: 0 };
            const nextAvail = cur.availableCredits + mem.creditsGranted;
            tx.set(wRef, {
              userId: mem.userId,
              availableCredits: nextAvail,
              usedCredits: cur.usedCredits,
              totalEarnedCredits: cur.totalEarnedCredits + mem.creditsGranted,
              expiryDate: mem.expiryDate,
              updatedAt: serverTimestamp(),
            });
            tx.set(doc(db, 'credit_ledger', ledgerId), {
              id: ledgerId,
              userId: mem.userId,
              type: 'credit_grant',
              amount: mem.creditsGranted,
              balanceAfter: nextAvail,
              referenceType: 'membership',
              referenceId: mem.id,
              idempotencyKey: `man_mem_${mem.id}`,
              description: `Manual payment verified for ${mem.planName}`,
              actorUid: sanitizeId(actorUid || mem.userId),
              createdAt: serverTimestamp(),
            });
          });
        }
      }
    }
    if (approve && txn.purpose === 'order') {
      await updateDoc(doc(db, 'orders', txn.referenceId), {
        status: 'Confirmed',
        amountPaidInr: txn.amountInr,
        updatedAt: serverTimestamp(),
      });
      mirrorDoc('orders', txn.referenceId, 'orders');
    }
    if (approve && txn.purpose === 'project') {
      await updateDoc(doc(db, 'projects', txn.referenceId), {
        status: 'Confirmed',
        amountPaidInr: txn.amountInr,
        updatedAt: serverTimestamp(),
      });
      mirrorDoc('projects', txn.referenceId, 'projects');
    }
    mirrorDoc('transactions', txn.id, 'transactions');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `transactions/${txn.id}`);
  }
}

export async function adminProcessRefund(
  refund: RefundRequest,
  decision: 'approved' | 'processed' | 'rejected',
  adminNotes: string,
  actorUid: string,
  creditsToRestoreOverride?: number
): Promise<void> {
  const restoreCredits = Math.max(
    0,
    creditsToRestoreOverride !== undefined ? creditsToRestoreOverride : refund.creditsToRestore || 0
  );
  try {
    await updateDoc(doc(db, 'refunds', refund.id), {
      status: decision,
      creditsToRestore: restoreCredits,
      adminNotes: clip(adminNotes, 1000),
      updatedAt: serverTimestamp(),
    });
    if (decision === 'processed') {
      await updateDoc(doc(db, 'transactions', refund.transactionId), {
        status: 'refunded',
        updatedAt: serverTimestamp(),
      });
      mirrorDoc('transactions', refund.transactionId, 'transactions');
      if (refund.referenceType === 'order' && refund.referenceId) {
        try {
          await updateDoc(doc(db, 'orders', refund.referenceId), {
            status: 'Refunded',
            updatedAt: serverTimestamp(),
          });
          mirrorDoc('orders', refund.referenceId, 'orders');
        } catch {
          // Non-fatal if order reference is missing
        }
      } else if (refund.referenceType === 'membership' && refund.referenceId) {
        try {
          await updateDoc(doc(db, 'memberships', refund.referenceId), {
            status: 'cancelled',
            updatedAt: serverTimestamp(),
          });
          mirrorDoc('memberships', refund.referenceId, 'memberships');
        } catch {
          // Non-fatal if membership reference is missing
        }
      }
      if (restoreCredits > 0) {
        await adminAdjustCredits({
          userId: refund.userId,
          delta: restoreCredits,
          reason: `Refund ${refund.id} processed`,
          actorUid,
          type: 'refund_credit',
        });
      }
    }
    mirrorDoc('refunds', refund.id, 'refunds');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `refunds/${refund.id}`);
  }
}

export async function adminSaveCoupon(coupon: Coupon): Promise<void> {
  const id = sanitizeId(coupon.id || makeId('cpn'));
  try {
    const existing = await getDoc(doc(db, 'coupons', id));
    await setDoc(doc(db, 'coupons', id), {
      ...coupon,
      id,
      code: coupon.code.trim().toUpperCase().slice(0, 40),
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('coupons', id, 'coupons');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `coupons/${id}`);
  }
}

export async function adminSaveStaff(staff: StaffMember): Promise<void> {
  const uid = sanitizeId(staff.uid);
  try {
    const existing = await getDoc(doc(db, 'staff', uid));
    await setDoc(doc(db, 'staff', uid), {
      ...staff,
      uid,
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('staff', uid, 'staff');
    if ((staff.role === 'Super Admin' || staff.role === 'Admin') && staff.status === 'active') {
      const existingAdm = await getDoc(doc(db, 'admins', uid));
      await setDoc(doc(db, 'admins', uid), {
        uid,
        email: clip(staff.email, MAX_LEN.email),
        name: clip(staff.name, MAX_LEN.displayName),
        role: staff.role,
        status: 'active',
        createdAt: existingAdm.exists() ? existingAdm.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      mirrorDoc('admins', uid, 'admins');
    } else {
      const existingAdm = await getDoc(doc(db, 'admins', uid));
      if (existingAdm.exists()) {
        await updateDoc(doc(db, 'admins', uid), {
          status: 'inactive',
          updatedAt: serverTimestamp(),
        });
        mirrorDoc('admins', uid, 'admins');
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `staff/${uid}`);
  }
}

export async function adminUpdateTicket(
  ticketId: string,
  updates: Partial<SupportTicket>
): Promise<void> {
  const safeId = sanitizeId(ticketId);
  try {
    await updateDoc(doc(db, 'tickets', safeId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('tickets', safeId, 'tickets');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tickets/${ticketId}`);
  }
}

export async function adminUpdateSocialRequest(
  id: string,
  updates: Partial<SocialRequest>
): Promise<void> {
  const safeId = sanitizeId(id);
  try {
    await updateDoc(doc(db, 'social_requests', safeId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    mirrorDoc('social_requests', safeId, 'socialRequests');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `social_requests/${id}`);
  }
}
