import crypto from 'node:crypto';
import { desc, eq, sql } from 'drizzle-orm';
import { db, isPostgresConfigured } from './index.ts';
import {
  admins,
  adminSecurityConfig,
  auditLogs,
  authAttempts,
  categories,
  coupons,
  creditLedger,
  creditWallets,
  databaseBackups,
  files,
  memberships,
  messages,
  notifications,
  orders,
  plans,
  processedWebhooks,
  projects,
  razorpayOrders,
  refunds,
  reviews,
  services,
  settings,
  socialRequests,
  staff,
  tickets,
  transactions,
  users,
} from './schema.ts';

function toDateOrNow(val: unknown): Date {
  if (!val) return new Date();
  if (val instanceof Date) return val;
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const sec = Number((val as { seconds?: unknown }).seconds);
    if (Number.isFinite(sec)) return new Date(sec * 1000);
  }
  return new Date();
}

function wrapDbError(label: string, error: unknown): never {
  console.error(`[PostgreSQL:${label}]`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

export async function upsertUserFromAuth(params: {
  uid: string;
  email: string;
  displayName?: string;
  photoUrl?: string;
}) {
  if (!isPostgresConfigured()) return null;
  try {
    const rows = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email || '',
        displayName: params.displayName || params.email.split('@')[0] || 'Member',
        photoUrl: params.photoUrl || '',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: params.email || '',
          updatedAt: new Date(),
        },
      })
      .returning();
    return rows[0] || null;
  } catch (error) {
    wrapDbError('upsertUserFromAuth', error);
  }
}

export async function saveRazorpayOrderBinding(params: {
  orderId: string;
  uid: string;
  amountInr: number;
  purpose: string;
  referenceId: string;
}) {
  if (!isPostgresConfigured()) return;
  try {
    await db
      .insert(razorpayOrders)
      .values({
        orderId: params.orderId,
        uid: params.uid,
        amountInr: Math.round(params.amountInr),
        purpose: params.purpose,
        referenceId: params.referenceId,
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error('[PostgreSQL:saveRazorpayOrderBinding]', error);
  }
}

export async function getRazorpayOrderBinding(orderId: string) {
  if (!isPostgresConfigured()) return null;
  try {
    const rows = await db
      .select()
      .from(razorpayOrders)
      .where(eq(razorpayOrders.orderId, orderId))
      .limit(1);
    return rows[0] || null;
  } catch {
    return null;
  }
}

export async function findVerifiedTransactionByPaymentId(paymentId: string) {
  if (!isPostgresConfigured()) return null;
  try {
    const rows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.razorpayPaymentId, paymentId))
      .limit(1);
    return rows[0] || null;
  } catch {
    return null;
  }
}

export async function isWebhookProcessedInPg(eventKey: string): Promise<boolean> {
  if (!isPostgresConfigured()) return false;
  try {
    const rows = await db
      .select({ eventKey: processedWebhooks.eventKey })
      .from(processedWebhooks)
      .where(eq(processedWebhooks.eventKey, eventKey))
      .limit(1);
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function markWebhookProcessedInPg(params: {
  eventKey: string;
  eventType: string;
  paymentId?: string;
  payloadHash: string;
}) {
  if (!isPostgresConfigured()) return;
  try {
    await db
      .insert(processedWebhooks)
      .values({
        eventKey: params.eventKey,
        eventType: params.eventType,
        paymentId: params.paymentId || '',
        payloadHash: params.payloadHash,
      })
      .onConflictDoNothing();

    if (params.paymentId && params.eventType === 'refund.processed') {
      await db
        .update(transactions)
        .set({ status: 'refunded', updatedAt: new Date() })
        .where(eq(transactions.razorpayPaymentId, params.paymentId));
    } else if (params.paymentId && params.eventType === 'payment.failed') {
      await db
        .update(transactions)
        .set({ status: 'failed', updatedAt: new Date() })
        .where(eq(transactions.razorpayPaymentId, params.paymentId));
    }
  } catch (error) {
    console.error('[PostgreSQL:markWebhookProcessed]', error);
  }
}

export async function getAdminPinConfig() {
  if (!isPostgresConfigured()) return null;
  try {
    const rows = await db
      .select()
      .from(adminSecurityConfig)
      .where(eq(adminSecurityConfig.id, 'primary'))
      .limit(1);
    return rows[0] || null;
  } catch {
    return null;
  }
}

export async function saveAdminPinHash(pinHash: string, claimedByUid: string) {
  if (!isPostgresConfigured()) return;
  try {
    await db
      .insert(adminSecurityConfig)
      .values({
        id: 'primary',
        pinHash,
        claimedByUid,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: adminSecurityConfig.id,
        set: {
          pinHash,
          claimedByUid,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    wrapDbError('saveAdminPinHash', error);
  }
}

export async function checkAttemptLock(attemptKey: string): Promise<{ locked: boolean; retryAfterSec: number }> {
  if (!isPostgresConfigured()) return { locked: false, retryAfterSec: 0 };
  try {
    const rows = await db
      .select()
      .from(authAttempts)
      .where(eq(authAttempts.attemptKey, attemptKey))
      .limit(1);
    const row = rows[0];
    if (!row || !row.lockedUntil) return { locked: false, retryAfterSec: 0 };
    const diffMs = row.lockedUntil.getTime() - Date.now();
    if (diffMs > 0) {
      return { locked: true, retryAfterSec: Math.ceil(diffMs / 1000) };
    }
    return { locked: false, retryAfterSec: 0 };
  } catch {
    return { locked: false, retryAfterSec: 0 };
  }
}

export async function recordAuthFailure(attemptKey: string, maxAttempts = 5, lockMinutes = 15): Promise<void> {
  if (!isPostgresConfigured()) return;
  try {
    const rows = await db
      .select()
      .from(authAttempts)
      .where(eq(authAttempts.attemptKey, attemptKey))
      .limit(1);
    const nextCount = (rows[0]?.failedCount || 0) + 1;
    const lockedUntil = nextCount >= maxAttempts ? new Date(Date.now() + lockMinutes * 60_000) : null;
    await db
      .insert(authAttempts)
      .values({
        attemptKey,
        failedCount: nextCount,
        lockedUntil,
        lastAttemptAt: new Date(),
      })
      .onConflictDoUpdate({
        target: authAttempts.attemptKey,
        set: {
          failedCount: nextCount,
          lockedUntil,
          lastAttemptAt: new Date(),
        },
      });
  } catch (error) {
    console.error('[PostgreSQL:recordAuthFailure]', error);
  }
}

export async function clearAuthFailure(attemptKey: string): Promise<void> {
  if (!isPostgresConfigured()) return;
  try {
    await db.delete(authAttempts).where(eq(authAttempts.attemptKey, attemptKey));
  } catch {
    // Non-fatal
  }
}

export async function writeServerAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
}) {
  if (!isPostgresConfigured()) return;
  try {
    const id = `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    await db.insert(auditLogs).values({
      id,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: params.action,
      targetCollection: params.targetCollection,
      targetId: params.targetId,
      summary: params.summary.slice(0, 500),
      createdAt: new Date(),
    });
  } catch (error) {
    console.error('[PostgreSQL:writeServerAuditLog]', error);
  }
}

export interface SyncDatasetPayload {
  users?: Array<Record<string, unknown>>;
  admins?: Array<Record<string, unknown>>;
  staff?: Array<Record<string, unknown>>;
  plans?: Array<Record<string, unknown>>;
  memberships?: Array<Record<string, unknown>>;
  categories?: Array<Record<string, unknown>>;
  services?: Array<Record<string, unknown>>;
  orders?: Array<Record<string, unknown>>;
  projects?: Array<Record<string, unknown>>;
  transactions?: Array<Record<string, unknown>>;
  refunds?: Array<Record<string, unknown>>;
  creditWallets?: Array<Record<string, unknown>>;
  creditLedger?: Array<Record<string, unknown>>;
  tickets?: Array<Record<string, unknown>>;
  messages?: Array<Record<string, unknown>>;
  notifications?: Array<Record<string, unknown>>;
  files?: Array<Record<string, unknown>>;
  coupons?: Array<Record<string, unknown>>;
  reviews?: Array<Record<string, unknown>>;
  auditLogs?: Array<Record<string, unknown>>;
  socialRequests?: Array<Record<string, unknown>>;
  settings?: Array<Record<string, unknown>>;
}

export async function syncRecordsToPostgres(payload: SyncDatasetPayload): Promise<{ syncedCount: number }> {
  if (!isPostgresConfigured()) {
    throw new Error('PostgreSQL environment variables (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME) are not configured.');
  }

  let syncedCount = 0;
  try {
    await db.transaction(async (tx) => {
      for (const r of payload.users || []) {
        if (!r.uid) continue;
        await tx
          .insert(users)
          .values({
            uid: String(r.uid),
            email: String(r.email || ''),
            displayName: String(r.displayName || 'Member'),
            phone: String(r.phone || ''),
            photoUrl: String(r.photoURL || r.photoUrl || ''),
            status: String(r.status || 'active'),
            role: String(r.role || 'customer'),
            whatsappConsent: Boolean(r.whatsappConsent),
            companyName: String(r.companyName || ''),
            instagramHandle: String(r.instagramHandle || ''),
            linkedinUrl: String(r.linkedinUrl || ''),
            youtubeChannel: String(r.youtubeChannel || ''),
            websiteUrl: String(r.websiteUrl || ''),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: {
              email: String(r.email || ''),
              displayName: String(r.displayName || 'Member'),
              phone: String(r.phone || ''),
              photoUrl: String(r.photoURL || r.photoUrl || ''),
              status: String(r.status || 'active'),
              whatsappConsent: Boolean(r.whatsappConsent),
              companyName: String(r.companyName || ''),
              instagramHandle: String(r.instagramHandle || ''),
              linkedinUrl: String(r.linkedinUrl || ''),
              youtubeChannel: String(r.youtubeChannel || ''),
              websiteUrl: String(r.websiteUrl || ''),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.admins || []) {
        if (!r.uid) continue;
        await tx
          .insert(admins)
          .values({
            uid: String(r.uid),
            email: String(r.email || ''),
            name: String(r.name || 'Admin'),
            role: String(r.role || 'Admin'),
            status: String(r.status || 'active'),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: admins.uid,
            set: {
              email: String(r.email || ''),
              name: String(r.name || 'Admin'),
              role: String(r.role || 'Admin'),
              status: String(r.status || 'active'),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.staff || []) {
        if (!r.uid) continue;
        await tx
          .insert(staff)
          .values({
            uid: String(r.uid),
            email: String(r.email || ''),
            name: String(r.name || 'Staff'),
            role: String(r.role || 'Service Staff'),
            permissions: Array.isArray(r.permissions) ? r.permissions.map(String) : [],
            status: String(r.status || 'active'),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: staff.uid,
            set: {
              email: String(r.email || ''),
              name: String(r.name || 'Staff'),
              role: String(r.role || 'Service Staff'),
              permissions: Array.isArray(r.permissions) ? r.permissions.map(String) : [],
              status: String(r.status || 'active'),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.plans || []) {
        if (!r.id) continue;
        await tx
          .insert(plans)
          .values({
            id: String(r.id),
            name: String(r.name || ''),
            description: String(r.description || ''),
            billingCycle: String(r.billingCycle || 'monthly'),
            durationDays: Number(r.durationDays || 30),
            priceInr: Number(r.priceInr || 0),
            creditsIncluded: Number(r.creditsIncluded || 0),
            includedServices: Array.isArray(r.includedServices) ? r.includedServices.map(String) : [],
            usageLimit: String(r.usageLimit || ''),
            revisionLimit: Number(r.revisionLimit || 0),
            supportPriority: String(r.supportPriority || 'Standard'),
            active: r.active !== false,
            sortOrder: Number(r.sortOrder || 0),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: plans.id,
            set: {
              name: String(r.name || ''),
              description: String(r.description || ''),
              billingCycle: String(r.billingCycle || 'monthly'),
              durationDays: Number(r.durationDays || 30),
              priceInr: Number(r.priceInr || 0),
              creditsIncluded: Number(r.creditsIncluded || 0),
              includedServices: Array.isArray(r.includedServices) ? r.includedServices.map(String) : [],
              usageLimit: String(r.usageLimit || ''),
              revisionLimit: Number(r.revisionLimit || 0),
              supportPriority: String(r.supportPriority || 'Standard'),
              active: r.active !== false,
              sortOrder: Number(r.sortOrder || 0),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.memberships || []) {
        if (!r.id) continue;
        await tx
          .insert(memberships)
          .values({
            id: String(r.id),
            userId: String(r.userId || ''),
            userEmail: String(r.userEmail || ''),
            userName: String(r.userName || ''),
            planId: String(r.planId || ''),
            planName: String(r.planName || ''),
            status: String(r.status || 'active'),
            pricePaidInr: Number(r.pricePaidInr || 0),
            creditsGranted: Number(r.creditsGranted || 0),
            startDate: String(r.startDate || ''),
            expiryDate: String(r.expiryDate || ''),
            transactionId: String(r.transactionId || ''),
            actionType: String(r.actionType || 'purchase'),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: memberships.id,
            set: {
              status: String(r.status || 'active'),
              expiryDate: String(r.expiryDate || ''),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.categories || []) {
        if (!r.id) continue;
        await tx
          .insert(categories)
          .values({
            id: String(r.id),
            name: String(r.name || ''),
            slug: String(r.slug || ''),
            description: String(r.description || ''),
            sortOrder: Number(r.sortOrder || 0),
            active: r.active !== false,
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: categories.id,
            set: {
              name: String(r.name || ''),
              slug: String(r.slug || ''),
              description: String(r.description || ''),
              sortOrder: Number(r.sortOrder || 0),
              active: r.active !== false,
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.services || []) {
        if (!r.id) continue;
        await tx
          .insert(services)
          .values({
            id: String(r.id),
            name: String(r.name || ''),
            description: String(r.description || ''),
            categoryId: String(r.categoryId || ''),
            categoryName: String(r.categoryName || ''),
            thumbnailUrl: String(r.thumbnailUrl || ''),
            priceInr: Number(r.priceInr || 0),
            creditCost: Number(r.creditCost || 0),
            deliveryDays: Number(r.deliveryDays || 1),
            fulfillmentMode: String(r.fulfillmentMode || 'online_digital'),
            requiredInfo: String(r.requiredInfo || ''),
            eligiblePlans: Array.isArray(r.eligiblePlans) ? r.eligiblePlans.map(String) : [],
            revisionLimit: Number(r.revisionLimit || 0),
            active: r.active !== false,
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: services.id,
            set: {
              name: String(r.name || ''),
              description: String(r.description || ''),
              categoryId: String(r.categoryId || ''),
              categoryName: String(r.categoryName || ''),
              priceInr: Number(r.priceInr || 0),
              creditCost: Number(r.creditCost || 0),
              deliveryDays: Number(r.deliveryDays || 1),
              fulfillmentMode: String(r.fulfillmentMode || 'online_digital'),
              active: r.active !== false,
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.orders || []) {
        if (!r.id) continue;
        await tx
          .insert(orders)
          .values({
            id: String(r.id),
            orderNumber: String(r.orderNumber || ''),
            userId: String(r.userId || ''),
            userName: String(r.userName || ''),
            userEmail: String(r.userEmail || ''),
            serviceId: String(r.serviceId || ''),
            serviceName: String(r.serviceName || ''),
            categoryName: String(r.categoryName || ''),
            status: String(r.status || 'Submitted'),
            requirements: String(r.requirements || ''),
            referenceLinks: String(r.referenceLinks || ''),
            quotationInr: Number(r.quotationInr || 0),
            amountPaidInr: Number(r.amountPaidInr || 0),
            creditsUsed: Number(r.creditsUsed || 0),
            paymentMethod: String(r.paymentMethod || 'pending'),
            transactionId: String(r.transactionId || ''),
            assignedStaffId: String(r.assignedStaffId || ''),
            assignedStaffName: String(r.assignedStaffName || ''),
            revisionCount: Number(r.revisionCount || 0),
            maxRevisions: Number(r.maxRevisions || 0),
            revisionNotes: String(r.revisionNotes || ''),
            deliverableNotes: String(r.deliverableNotes || ''),
            deliverableUrls: Array.isArray(r.deliverableUrls) ? r.deliverableUrls.map(String) : [],
            requestNonce: String(r.requestNonce || ''),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: orders.id,
            set: {
              status: String(r.status || 'Submitted'),
              quotationInr: Number(r.quotationInr || 0),
              amountPaidInr: Number(r.amountPaidInr || 0),
              creditsUsed: Number(r.creditsUsed || 0),
              paymentMethod: String(r.paymentMethod || 'pending'),
              transactionId: String(r.transactionId || ''),
              assignedStaffId: String(r.assignedStaffId || ''),
              assignedStaffName: String(r.assignedStaffName || ''),
              revisionCount: Number(r.revisionCount || 0),
              revisionNotes: String(r.revisionNotes || ''),
              deliverableNotes: String(r.deliverableNotes || ''),
              deliverableUrls: Array.isArray(r.deliverableUrls) ? r.deliverableUrls.map(String) : [],
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.projects || []) {
        if (!r.id) continue;
        await tx
          .insert(projects)
          .values({
            id: String(r.id),
            projectNumber: String(r.projectNumber || ''),
            userId: String(r.userId || ''),
            userName: String(r.userName || ''),
            userEmail: String(r.userEmail || ''),
            title: String(r.title || ''),
            projectType: String(r.projectType || ''),
            description: String(r.description || ''),
            budgetRange: String(r.budgetRange || ''),
            referenceLinks: String(r.referenceLinks || ''),
            quotationInr: Number(r.quotationInr || 0),
            amountPaidInr: Number(r.amountPaidInr || 0),
            status: String(r.status || 'Submitted'),
            assignedStaffId: String(r.assignedStaffId || ''),
            assignedStaffName: String(r.assignedStaffName || ''),
            deadline: String(r.deadline || ''),
            milestones: Array.isArray(r.milestones) ? (r.milestones as Array<Record<string, unknown>>) : [],
            feedbackNotes: String(r.feedbackNotes || ''),
            revisionCount: Number(r.revisionCount || 0),
            finalDeliveryUrls: Array.isArray(r.finalDeliveryUrls) ? r.finalDeliveryUrls.map(String) : [],
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: projects.id,
            set: {
              quotationInr: Number(r.quotationInr || 0),
              amountPaidInr: Number(r.amountPaidInr || 0),
              status: String(r.status || 'Submitted'),
              assignedStaffId: String(r.assignedStaffId || ''),
              assignedStaffName: String(r.assignedStaffName || ''),
              deadline: String(r.deadline || ''),
              milestones: Array.isArray(r.milestones) ? (r.milestones as Array<Record<string, unknown>>) : [],
              feedbackNotes: String(r.feedbackNotes || ''),
              revisionCount: Number(r.revisionCount || 0),
              finalDeliveryUrls: Array.isArray(r.finalDeliveryUrls) ? r.finalDeliveryUrls.map(String) : [],
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.transactions || []) {
        if (!r.id) continue;
        await tx
          .insert(transactions)
          .values({
            id: String(r.id),
            userId: String(r.userId || ''),
            userEmail: String(r.userEmail || ''),
            userName: String(r.userName || ''),
            purpose: String(r.purpose || 'order'),
            referenceId: String(r.referenceId || ''),
            amountInr: Number(r.amountInr || 0),
            discountInr: Number(r.discountInr || 0),
            couponCode: String(r.couponCode || ''),
            currency: String(r.currency || 'INR'),
            gateway: String(r.gateway || 'razorpay'),
            razorpayOrderId: String(r.razorpayOrderId || ''),
            razorpayPaymentId: String(r.razorpayPaymentId || ''),
            verificationToken: String(r.verificationToken || ''),
            status: String(r.status || 'created'),
            receiptNumber: String(r.receiptNumber || ''),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: transactions.id,
            set: {
              status: String(r.status || 'created'),
              razorpayOrderId: String(r.razorpayOrderId || ''),
              razorpayPaymentId: String(r.razorpayPaymentId || ''),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.refunds || []) {
        if (!r.id) continue;
        await tx
          .insert(refunds)
          .values({
            id: String(r.id),
            userId: String(r.userId || ''),
            userEmail: String(r.userEmail || ''),
            transactionId: String(r.transactionId || ''),
            referenceType: String(r.referenceType || 'order'),
            referenceId: String(r.referenceId || ''),
            amountInr: Number(r.amountInr || 0),
            creditsToRestore: Number(r.creditsToRestore || 0),
            reason: String(r.reason || ''),
            status: String(r.status || 'requested'),
            adminNotes: String(r.adminNotes || ''),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: refunds.id,
            set: {
              status: String(r.status || 'requested'),
              creditsToRestore: Number(r.creditsToRestore || 0),
              adminNotes: String(r.adminNotes || ''),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.creditWallets || []) {
        if (!r.userId) continue;
        await tx
          .insert(creditWallets)
          .values({
            userId: String(r.userId),
            availableCredits: Number(r.availableCredits || 0),
            usedCredits: Number(r.usedCredits || 0),
            totalEarnedCredits: Number(r.totalEarnedCredits || 0),
            expiryDate: String(r.expiryDate || ''),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: creditWallets.userId,
            set: {
              availableCredits: Number(r.availableCredits || 0),
              usedCredits: Number(r.usedCredits || 0),
              totalEarnedCredits: Number(r.totalEarnedCredits || 0),
              expiryDate: String(r.expiryDate || ''),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.creditLedger || []) {
        if (!r.id) continue;
        await tx
          .insert(creditLedger)
          .values({
            id: String(r.id),
            userId: String(r.userId || ''),
            type: String(r.type || 'admin_adjustment'),
            amount: Number(r.amount || 0),
            balanceAfter: Number(r.balanceAfter || 0),
            referenceType: String(r.referenceType || ''),
            referenceId: String(r.referenceId || ''),
            idempotencyKey: String(r.idempotencyKey || r.id),
            description: String(r.description || ''),
            actorUid: String(r.actorUid || r.userId || ''),
            createdAt: toDateOrNow(r.createdAt),
          })
          .onConflictDoNothing();
        syncedCount += 1;
      }

      for (const r of payload.tickets || []) {
        if (!r.id) continue;
        await tx
          .insert(tickets)
          .values({
            id: String(r.id),
            ticketNumber: String(r.ticketNumber || ''),
            userId: String(r.userId || ''),
            userName: String(r.userName || ''),
            userEmail: String(r.userEmail || ''),
            category: String(r.category || ''),
            subject: String(r.subject || ''),
            description: String(r.description || ''),
            priority: String(r.priority || 'Medium'),
            status: String(r.status || 'Open'),
            assignedStaffId: String(r.assignedStaffId || ''),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: tickets.id,
            set: {
              priority: String(r.priority || 'Medium'),
              status: String(r.status || 'Open'),
              assignedStaffId: String(r.assignedStaffId || ''),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.messages || []) {
        if (!r.id) continue;
        await tx
          .insert(messages)
          .values({
            id: String(r.id),
            threadType: String(r.threadType || 'ticket'),
            threadId: String(r.threadId || ''),
            userId: String(r.userId || ''),
            senderUid: String(r.senderUid || ''),
            senderName: String(r.senderName || ''),
            senderRole: String(r.senderRole || 'customer'),
            body: String(r.body || ''),
            channel: String(r.channel || 'portal'),
            deliveryStatus: String(r.deliveryStatus || ''),
            templateName: String(r.templateName || ''),
            createdAt: toDateOrNow(r.createdAt),
          })
          .onConflictDoNothing();
        syncedCount += 1;
      }

      for (const r of payload.notifications || []) {
        if (!r.id) continue;
        await tx
          .insert(notifications)
          .values({
            id: String(r.id),
            recipientUid: String(r.recipientUid || ''),
            recipientRole: String(r.recipientRole || 'customer'),
            title: String(r.title || ''),
            body: String(r.body || ''),
            category: String(r.category || ''),
            read: Boolean(r.read),
            createdAt: toDateOrNow(r.createdAt),
          })
          .onConflictDoUpdate({
            target: notifications.id,
            set: { read: Boolean(r.read) },
          });
        syncedCount += 1;
      }

      for (const r of payload.files || []) {
        if (!r.id) continue;
        await tx
          .insert(files)
          .values({
            id: String(r.id),
            ownerId: String(r.ownerId || ''),
            contextType: String(r.contextType || 'order'),
            contextId: String(r.contextId || ''),
            fileName: String(r.fileName || ''),
            mimeType: String(r.mimeType || 'application/octet-stream'),
            sizeBytes: Number(r.sizeBytes || 0),
            storagePath: String(r.storagePath || ''),
            downloadUrl: String(r.downloadUrl || ''),
            createdAt: toDateOrNow(r.createdAt),
          })
          .onConflictDoNothing();
        syncedCount += 1;
      }

      for (const r of payload.coupons || []) {
        if (!r.id || !r.code) continue;
        await tx
          .insert(coupons)
          .values({
            id: String(r.id),
            code: String(r.code),
            discountType: String(r.discountType || 'percent'),
            discountValue: Number(r.discountValue || 0),
            minOrderInr: Number(r.minOrderInr || 0),
            eligiblePlanIds: Array.isArray(r.eligiblePlanIds) ? r.eligiblePlanIds.map(String) : [],
            maxUses: Number(r.maxUses || 1),
            usedCount: Number(r.usedCount || 0),
            expiryDate: String(r.expiryDate || ''),
            active: r.active !== false,
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: coupons.id,
            set: {
              usedCount: Number(r.usedCount || 0),
              maxUses: Number(r.maxUses || 1),
              active: r.active !== false,
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.reviews || []) {
        if (!r.id) continue;
        await tx
          .insert(reviews)
          .values({
            id: String(r.id),
            userId: String(r.userId || ''),
            userName: String(r.userName || ''),
            serviceId: String(r.serviceId || ''),
            orderId: String(r.orderId || ''),
            rating: Number(r.rating || 5),
            comment: String(r.comment || ''),
            approved: Boolean(r.approved),
            createdAt: toDateOrNow(r.createdAt),
          })
          .onConflictDoUpdate({
            target: reviews.id,
            set: { approved: Boolean(r.approved) },
          });
        syncedCount += 1;
      }

      for (const r of payload.auditLogs || []) {
        if (!r.id) continue;
        await tx
          .insert(auditLogs)
          .values({
            id: String(r.id),
            actorUid: String(r.actorUid || ''),
            actorEmail: String(r.actorEmail || ''),
            actorRole: String(r.actorRole || ''),
            action: String(r.action || ''),
            targetCollection: String(r.targetCollection || ''),
            targetId: String(r.targetId || ''),
            summary: String(r.summary || ''),
            createdAt: toDateOrNow(r.createdAt),
          })
          .onConflictDoNothing();
        syncedCount += 1;
      }

      for (const r of payload.socialRequests || []) {
        if (!r.id) continue;
        await tx
          .insert(socialRequests)
          .values({
            id: String(r.id),
            userId: String(r.userId || ''),
            userName: String(r.userName || ''),
            platform: String(r.platform || 'Instagram'),
            requestType: String(r.requestType || 'Post Design'),
            title: String(r.title || ''),
            brief: String(r.brief || ''),
            scheduledDate: String(r.scheduledDate || ''),
            captionDraft: String(r.captionDraft || ''),
            assetUrl: String(r.assetUrl || ''),
            reportSummary: String(r.reportSummary || ''),
            status: String(r.status || 'Requested'),
            createdAt: toDateOrNow(r.createdAt),
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: socialRequests.id,
            set: {
              scheduledDate: String(r.scheduledDate || ''),
              captionDraft: String(r.captionDraft || ''),
              assetUrl: String(r.assetUrl || ''),
              reportSummary: String(r.reportSummary || ''),
              status: String(r.status || 'Requested'),
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }

      for (const r of payload.settings || []) {
        const sid = String(r.id || 'site');
        await tx
          .insert(settings)
          .values({
            id: sid,
            data: r,
            updatedAt: toDateOrNow(r.updatedAt),
          })
          .onConflictDoUpdate({
            target: settings.id,
            set: {
              data: r,
              updatedAt: toDateOrNow(r.updatedAt),
            },
          });
        syncedCount += 1;
      }
    });
    return { syncedCount };
  } catch (error) {
    wrapDbError('syncRecordsToPostgres', error);
  }
}

export async function getPostgresStats() {
  if (!isPostgresConfigured()) {
    return { configured: false, counts: {}, backups: [] };
  }
  try {
    const countQuery = async (table: unknown) => {
      const res = await db.execute(sql`SELECT count(*)::int AS c FROM ${table as never}`);
      return Number((res.rows[0] as { c?: number })?.c || 0);
    };

    const [
      usersCount,
      plansCount,
      membershipsCount,
      servicesCount,
      ordersCount,
      projectsCount,
      transactionsCount,
      refundsCount,
      walletsCount,
      ledgerCount,
      ticketsCount,
      filesCount,
      auditCount,
      backups,
    ] = await Promise.all([
      countQuery(users),
      countQuery(plans),
      countQuery(memberships),
      countQuery(services),
      countQuery(orders),
      countQuery(projects),
      countQuery(transactions),
      countQuery(refunds),
      countQuery(creditWallets),
      countQuery(creditLedger),
      countQuery(tickets),
      countQuery(files),
      countQuery(auditLogs),
      db
        .select({
          id: databaseBackups.id,
          createdByUid: databaseBackups.createdByUid,
          triggerType: databaseBackups.triggerType,
          checksumSha256: databaseBackups.checksumSha256,
          recordCount: databaseBackups.recordCount,
          createdAt: databaseBackups.createdAt,
        })
        .from(databaseBackups)
        .orderBy(desc(databaseBackups.createdAt))
        .limit(15),
    ]);

    return {
      configured: true,
      counts: {
        users: usersCount,
        plans: plansCount,
        memberships: membershipsCount,
        services: servicesCount,
        orders: ordersCount,
        projects: projectsCount,
        transactions: transactionsCount,
        refunds: refundsCount,
        creditWallets: walletsCount,
        creditLedger: ledgerCount,
        tickets: ticketsCount,
        files: filesCount,
        auditLogs: auditCount,
      },
      backups,
    };
  } catch (error) {
    wrapDbError('getPostgresStats', error);
  }
}

export async function createPostgresBackupSnapshot(params: {
  createdByUid: string;
  triggerType?: 'manual' | 'automated';
}) {
  if (!isPostgresConfigured()) {
    throw new Error('PostgreSQL is not configured on the server.');
  }
  try {
    const [
      usersRows,
      adminsRows,
      staffRows,
      plansRows,
      membershipsRows,
      categoriesRows,
      servicesRows,
      ordersRows,
      projectsRows,
      transactionsRows,
      refundsRows,
      walletsRows,
      ledgerRows,
      ticketsRows,
      messagesRows,
      notificationsRows,
      filesRows,
      couponsRows,
      reviewsRows,
      auditRows,
      socialRows,
      settingsRows,
    ] = await Promise.all([
      db.select().from(users),
      db.select().from(admins),
      db.select().from(staff),
      db.select().from(plans),
      db.select().from(memberships),
      db.select().from(categories),
      db.select().from(services),
      db.select().from(orders),
      db.select().from(projects),
      db.select().from(transactions),
      db.select().from(refunds),
      db.select().from(creditWallets),
      db.select().from(creditLedger),
      db.select().from(tickets),
      db.select().from(messages),
      db.select().from(notifications),
      db.select().from(files),
      db.select().from(coupons),
      db.select().from(reviews),
      db.select().from(auditLogs),
      db.select().from(socialRequests),
      db.select().from(settings),
    ]);

    const dataset: SyncDatasetPayload = {
      users: usersRows,
      admins: adminsRows,
      staff: staffRows,
      plans: plansRows,
      memberships: membershipsRows,
      categories: categoriesRows,
      services: servicesRows,
      orders: ordersRows,
      projects: projectsRows,
      transactions: transactionsRows,
      refunds: refundsRows,
      creditWallets: walletsRows,
      creditLedger: ledgerRows,
      tickets: ticketsRows,
      messages: messagesRows,
      notifications: notificationsRows,
      files: filesRows,
      coupons: couponsRows,
      reviews: reviewsRows,
      auditLogs: auditRows,
      socialRequests: socialRows,
      settings: settingsRows.map((s) => ({ ...(s.data || {}), id: s.id, updatedAt: s.updatedAt })),
    };

    const recordCount = Object.values(dataset).reduce(
      (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
      0
    );

    const canonical = JSON.stringify(dataset);
    const checksumSha256 = crypto.createHash('sha256').update(canonical).digest('hex');
    const id = `bak_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

    const snapshotPayload = {
      format: 'nexscan-pro-postgres-backup-v1',
      backupId: id,
      exportedAt: new Date().toISOString(),
      checksumSha256,
      recordCount,
      data: dataset,
    };

    await db.insert(databaseBackups).values({
      id,
      createdByUid: params.createdByUid,
      triggerType: params.triggerType || 'manual',
      checksumSha256,
      recordCount,
      snapshotJson: snapshotPayload,
      createdAt: new Date(),
    });

    return snapshotPayload;
  } catch (error) {
    wrapDbError('createPostgresBackupSnapshot', error);
  }
}

export async function getPostgresBackupById(id: string) {
  if (!isPostgresConfigured()) return null;
  try {
    const rows = await db
      .select()
      .from(databaseBackups)
      .where(eq(databaseBackups.id, id))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    wrapDbError('getPostgresBackupById', error);
  }
}

export async function maybeRunAutomatedBackup(actorUid: string) {
  if (!isPostgresConfigured()) return null;
  try {
    const recent = await db
      .select({ createdAt: databaseBackups.createdAt })
      .from(databaseBackups)
      .orderBy(desc(databaseBackups.createdAt))
      .limit(1);
    const lastTs = recent[0]?.createdAt?.getTime() || 0;
    if (Date.now() - lastTs < 24 * 60 * 60 * 1000) {
      return null;
    }
    return await createPostgresBackupSnapshot({ createdByUid: actorUid, triggerType: 'automated' });
  } catch {
    return null;
  }
}

export async function restorePostgresBackupSnapshot(params: {
  snapshot: {
    checksumSha256?: string;
    data?: SyncDatasetPayload;
  };
  actorUid: string;
  actorEmail: string;
}) {
  if (!params.snapshot || !params.snapshot.data || typeof params.snapshot.data !== 'object') {
    throw new Error('Invalid backup payload: missing data object.');
  }
  if (params.snapshot.checksumSha256) {
    const actualChecksum = crypto
      .createHash('sha256')
      .update(JSON.stringify(params.snapshot.data))
      .digest('hex');
    if (actualChecksum !== params.snapshot.checksumSha256) {
      throw new Error('Backup checksum verification failed. File may be corrupted or modified.');
    }
  }
  const res = await syncRecordsToPostgres(params.snapshot.data);
  await writeServerAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: 'Super Admin',
    action: 'POSTGRES_BACKUP_RESTORE',
    targetCollection: 'database_backups',
    targetId: 'merge_restore',
    summary: `Non-destructive merge restore applied ${res.syncedCount} records to PostgreSQL.`,
  });
  return res;
}
