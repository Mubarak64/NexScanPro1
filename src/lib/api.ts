import { auth } from './firebase';
import type { IntegrationStatus, PostgresStats } from '../types/domain';

async function authHeaders(): Promise<HeadersInit> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseJsonSafe<T>(res: Response, fallback: T): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

export async function getIntegrationStatus(): Promise<IntegrationStatus> {
  const res = await fetch('/api/integrations/status');
  if (!res.ok) {
    throw new Error('Failed to fetch integration status');
  }
  return (await res.json()) as IntegrationStatus;
}

export async function createRazorpayOrder(payload: {
  amountInr: number;
  purpose: 'membership' | 'order' | 'project' | 'credit_topup';
  referenceId: string;
  receipt?: string;
}): Promise<{
  configured: boolean;
  keyId?: string;
  order?: { id: string; amount: number; currency: string; receipt: string };
  error?: string;
}> {
  const res = await fetch('/api/razorpay/create-order', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonSafe(res, {
    configured: false,
    error: `Server returned HTTP ${res.status}`,
  });
}

export async function verifyRazorpayPayment(payload: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<{
  verified: boolean;
  duplicate?: boolean;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  verificationToken?: string;
  error?: string;
}> {
  const res = await fetch('/api/razorpay/verify-payment', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonSafe(res, {
    verified: false,
    error: `Server returned HTTP ${res.status}`,
  });
}

export async function sendWhatsAppMessage(payload: {
  to: string;
  templateName?: string;
  languageCode?: string;
  body?: string;
  consentConfirmed: boolean;
}): Promise<{
  configured: boolean;
  sent: boolean;
  status: string;
  error?: string;
}> {
  const res = await fetch('/api/whatsapp/send', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonSafe(res, {
    configured: false,
    sent: false,
    status: 'Failed',
    error: `Server returned HTTP ${res.status}`,
  });
}

export async function sendEmailNotification(payload: {
  to: string;
  subject: string;
  text: string;
}): Promise<{
  configured: boolean;
  sent: boolean;
  status: string;
  error?: string;
}> {
  const res = await fetch('/api/email/send', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonSafe(res, {
    configured: false,
    sent: false,
    status: 'Failed',
    error: `Server returned HTTP ${res.status}`,
  });
}

export async function dispatchNotification(payload: {
  recipientEmail?: string;
  recipientPhone?: string;
  whatsappConsent?: boolean;
  subject: string;
  body: string;
  templateName?: string;
}): Promise<void> {
  try {
    if (!auth.currentUser) return;
    await fetch('/api/notifications/dispatch', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-fatal background notification
  }
}

export async function syncRecordsToPostgres(payload: Record<string, unknown>): Promise<void> {
  try {
    if (!auth.currentUser) return;
    await fetch('/api/db/sync-record', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-fatal mirror sync
  }
}

export async function adminFetchPostgresStats(): Promise<PostgresStats> {
  const res = await fetch('/api/admin/db/stats', {
    headers: await authHeaders(),
  });
  if (!res.ok) {
    throw new Error('Failed to fetch PostgreSQL database status');
  }
  return (await res.json()) as PostgresStats;
}

export async function adminSyncAllToPostgres(payload: Record<string, unknown>): Promise<{
  synced: boolean;
  syncedCount?: number;
  automatedBackupId?: string | null;
  error?: string;
}> {
  const res = await fetch('/api/admin/db/sync-all', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonSafe(res, { synced: false, error: `Server returned HTTP ${res.status}` });
}

export async function adminCreatePostgresBackup(): Promise<{
  backupId?: string;
  recordCount?: number;
  checksumSha256?: string;
  error?: string;
}> {
  const res = await fetch('/api/admin/db/backup', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({}),
  });
  return parseJsonSafe(res, { error: `Server returned HTTP ${res.status}` });
}

export async function adminDownloadPostgresBackup(backupId: string): Promise<void> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const res = await fetch(`/api/admin/db/backup/${encodeURIComponent(backupId)}/download`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Backup download failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexscan-backup-${backupId}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function adminRestorePostgresBackup(
  snapshot: unknown
): Promise<{ restored: boolean; syncedCount?: number; error?: string }> {
  const res = await fetch('/api/admin/db/restore', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ snapshot, confirmMerge: true }),
  });
  return parseJsonSafe(res, { restored: false, error: `Server returned HTTP ${res.status}` });
}

export async function adminDownloadProjectZip(): Promise<void> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const res = await fetch('/api/admin/export-zip', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`ZIP export failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nexscan-pro-production.zip';
  a.click();
  URL.revokeObjectURL(url);
}

export async function getAdminSecurityStatus(): Promise<{
  pinConfigured: boolean;
  envOverride: boolean;
  claimedByCurrentUser: boolean;
}> {
  const res = await fetch('/api/admin/security-status', {
    headers: await authHeaders(),
  });
  if (!res.ok) throw new Error('Unable to read admin security status');
  return (await res.json()) as {
    pinConfigured: boolean;
    envOverride: boolean;
    claimedByCurrentUser: boolean;
  };
}

export async function setupAdminPin(pin: string): Promise<{ configured?: boolean; error?: string }> {
  const res = await fetch('/api/admin/setup-pin', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ pin }),
  });
  return parseJsonSafe(res, { error: `Server returned HTTP ${res.status}` });
}

export async function verifyAdminPin(pin: string): Promise<{ verified: boolean; error?: string }> {
  const res = await fetch('/api/admin/verify-pin', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ pin }),
  });
  return parseJsonSafe(res, { verified: false, error: `Server returned HTTP ${res.status}` });
}
