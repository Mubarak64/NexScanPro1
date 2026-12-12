import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { adminAuth, firebaseProjectId, firestoreDatabaseId } from '../lib/firebase-admin.ts';
import {
  hashPinScrypt,
  isRazorpayLiveKey,
  isRazorpayTestKey,
  verifyPinScrypt,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../lib/serverSecurity.ts';
import { isPostgresConfigured } from '../db/index.ts';
import {
  checkAttemptLock,
  clearAuthFailure,
  createPostgresBackupSnapshot,
  findVerifiedTransactionByPaymentId,
  getAdminPinConfig,
  getPostgresBackupById,
  getPostgresStats,
  getRazorpayOrderBinding,
  isWebhookProcessedInPg,
  markWebhookProcessedInPg,
  maybeRunAutomatedBackup,
  recordAuthFailure,
  restorePostgresBackupSnapshot,
  saveAdminPinHash,
  saveRazorpayOrderBinding,
  syncRecordsToPostgres,
  upsertUserFromAuth,
  writeServerAuditLog,
  type SyncDatasetPayload,
} from '../db/repository.ts';
import { generateProjectZipBuffer } from '../lib/zipExporter.ts';

const BOOTSTRAP_ADMIN_EMAIL = 'iamaryan6283@gmail.com';
const SERVER_SIGNING_SECRET =
  process.env.SERVER_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

// Fallback in-memory stores when running before PostgreSQL credentials are configured
const processedWebhookEvents = new Set<string>();
const createdRazorpayOrders = new Map<
  string,
  { uid: string; amountInr: number; purpose: string; referenceId: string; createdAt: string }
>();
const verifiedPaymentIds = new Map<string, { orderId: string; uid: string; verifiedAt: string }>();
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();
const memoryPinFailures = new Map<string, { count: number; lockedUntil: number }>();

let claimedAdminPinHash: string | null = null;
let claimedAdminUid: string | null = null;

function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const entry = rateLimitStore.get(key);
    if (!entry || now > entry.resetAt) {
      rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= maxRequests) {
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment before trying again.',
      });
    }
    entry.count += 1;
    return next();
  };
}

function getAllowedHosts(req: Request): Set<string> {
  const hosts = new Set<string>();
  const reqHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (typeof reqHost === 'string' && reqHost.trim()) {
    hosts.add(reqHost.split(',')[0].trim().toLowerCase());
  }
  for (const envUrl of [process.env.APP_URL, process.env.URL, process.env.DEPLOY_PRIME_URL]) {
    if (envUrl && /^https?:\/\//i.test(envUrl)) {
      try {
        hosts.add(new URL(envUrl).host.toLowerCase());
      } catch {
        // Ignore invalid URL env
      }
    }
  }
  if (process.env.ALLOWED_ORIGINS) {
    for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
      const cleaned = entry.trim();
      if (!cleaned) continue;
      try {
        hosts.add(/^https?:\/\//i.test(cleaned) ? new URL(cleaned).host.toLowerCase() : cleaned.toLowerCase());
      } catch {
        // Ignore malformed entry
      }
    }
  }
  return hosts;
}

function verifyOriginMiddleware(req: Request, res: Response, next: NextFunction) {
  if (
    req.method === 'GET' ||
    req.method === 'HEAD' ||
    req.method === 'OPTIONS' ||
    req.path === '/api/razorpay/webhook'
  ) {
    return next();
  }
  const origin = req.headers.origin;
  if (!origin) {
    return next();
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const allowed = getAllowedHosts(req);
    if (allowed.has(originHost)) {
      return next();
    }
    if (
      originHost.startsWith('localhost:') ||
      originHost.startsWith('127.0.0.1:')
    ) {
      return next();
    }
    return res.status(403).json({ error: 'Cross-origin mutation blocked by security policy.' });
  } catch {
    return res.status(403).json({ error: 'Malformed Origin header.' });
  }
}

export interface AuthedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    idToken: string;
    name?: string;
    picture?: string;
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!adminAuth) {
    return res.status(503).json({ error: 'Firebase project is not initialized on server.' });
  }
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization Bearer token.' });
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Empty ID token.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email || '',
      emailVerified: Boolean(decoded.email_verified),
      idToken,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      picture: typeof decoded.picture === 'string' ? decoded.picture : undefined,
    };
    if (isPostgresConfigured()) {
      upsertUserFromAuth({
        uid: decoded.uid,
        email: decoded.email || '',
        displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
        photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      }).catch(() => {
        // Non-fatal background sync on auth
      });
    }
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

async function checkFirestoreDocActive(
  collectionName: 'admins' | 'staff',
  uid: string,
  idToken: string
): Promise<boolean> {
  if (!firebaseProjectId) return false;
  const safeUid = uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodeURIComponent(
    firestoreDatabaseId
  )}/documents/${collectionName}/${encodeURIComponent(safeUid)}`;

  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as {
      fields?: { status?: { stringValue?: string } };
    };
    return data.fields?.status?.stringValue === 'active';
  } catch {
    return false;
  }
}

async function isCallerStaffOrAdmin(user: NonNullable<AuthedRequest['authUser']>, adminOnly: boolean): Promise<boolean> {
  if (!user.emailVerified) return false;
  if (user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) return true;
  if (await checkFirestoreDocActive('admins', user.uid, user.idToken)) return true;
  if (!adminOnly && (await checkFirestoreDocActive('staff', user.uid, user.idToken))) return true;
  return false;
}

async function requireRole(req: AuthedRequest, res: Response, next: NextFunction, adminOnly: boolean) {
  const user = req.authUser;
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (!user.emailVerified) {
    return res.status(403).json({ error: 'Verified email is required for administrative actions.' });
  }
  if (await isCallerStaffOrAdmin(user, adminOnly)) {
    return next();
  }
  return res.status(403).json({
    error: adminOnly
      ? 'Administrator privileges required.'
      : 'Staff or Administrator privileges required.',
  });
}

const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction) =>
  requireRole(req, res, next, true);
const requireStaffOrAdmin = (req: AuthedRequest, res: Response, next: NextFunction) =>
  requireRole(req, res, next, false);

async function sendWhatsAppMessage(params: {
  to: string;
  templateName?: string;
  languageCode?: string;
  body?: string;
}) {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!accessToken || !phoneNumberId) {
    return {
      configured: false,
      sent: false,
      status: 'Not Configured',
      error:
        'WhatsApp Business API credentials (WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID) are not configured.',
    };
  }
  const normalizedTo = params.to.replace(/[^\d]/g, '');
  const payload = params.templateName
    ? {
        messaging_product: 'whatsapp',
        to: normalizedTo,
        type: 'template',
        template: {
          name: String(params.templateName).slice(0, 100),
          language: { code: params.languageCode || 'en' },
        },
      }
    : {
        messaging_product: 'whatsapp',
        to: normalizedTo,
        type: 'text',
        text: { body: String(params.body || '').slice(0, 1024) },
      };

  const waResponse = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );
  const waData = (await waResponse.json()) as Record<string, unknown>;
  if (!waResponse.ok) {
    return {
      configured: true,
      sent: false,
      status: 'Failed',
      httpStatus: waResponse.status,
      error: 'WhatsApp API rejected the message request.',
      details: waData,
    };
  }
  return { configured: true, sent: true, status: 'Sent', response: waData };
}

async function sendResendEmail(params: { to: string; subject: string; text: string }) {
  const resendKey = process.env.RESEND_API_KEY;
  const emailFrom = process.env.EMAIL_FROM || 'Mubarak Digital Club <onboarding@resend.dev>';
  if (!resendKey) {
    return {
      configured: false,
      sent: false,
      status: 'Not Configured',
      error: 'Email integration (RESEND_API_KEY) is not configured on the server.',
    };
  }
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: emailFrom,
      to: [params.to.trim()],
      subject: params.subject.trim().slice(0, 160),
      text: String(params.text || '').slice(0, 4000),
    }),
  });
  const data = (await resp.json()) as Record<string, unknown>;
  if (!resp.ok) {
    return {
      configured: true,
      sent: false,
      status: 'Failed',
      httpStatus: resp.status,
      error: 'Email provider rejected the request.',
      details: data,
    };
  }
  return { configured: true, sent: true, status: 'Sent', response: data };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Secure HTTP headers (iframe-compatible: avoids X-Frame-Options)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(verifyOriginMiddleware);

  // --- Razorpay Webhook Route (Raw Body MUST be parsed before express.json()) ---
  app.post(
    '/api/razorpay/webhook',
    createRateLimiter(60, 60_000),
    express.raw({ type: 'application/json', limit: '512kb' }),
    async (req: Request, res: Response) => {
      const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
      if (!webhookSecret) {
        return res.status(503).json({
          configured: false,
          error: 'RAZORPAY_WEBHOOK_SECRET is not configured on the server.',
        });
      }

      const signature = req.headers['x-razorpay-signature'];
      if (typeof signature !== 'string' || !signature) {
        return res.status(400).json({ error: 'Missing X-Razorpay-Signature header.' });
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
      if (!verifyRazorpayWebhookSignature({ rawBody, signature, webhookSecret })) {
        return res.status(401).json({ error: 'Invalid webhook signature.' });
      }

      let eventPayload: Record<string, unknown> = {};
      try {
        eventPayload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
      } catch {
        return res.status(400).json({ error: 'Invalid JSON webhook body.' });
      }

      const eventHeaderId = req.headers['x-razorpay-event-id'];
      const fallbackHash = crypto.createHash('sha256').update(rawBody).digest('hex');
      const eventKey = typeof eventHeaderId === 'string' && eventHeaderId ? eventHeaderId : fallbackHash;

      if (processedWebhookEvents.has(eventKey) || (await isWebhookProcessedInPg(eventKey))) {
        return res.status(200).json({ received: true, status: 'duplicate_ignored', eventKey });
      }

      processedWebhookEvents.add(eventKey);
      const eventType = typeof eventPayload.event === 'string' ? eventPayload.event : 'unknown';
      const payloadObj = eventPayload.payload as Record<string, { entity?: { id?: string } }> | undefined;
      const paymentId = payloadObj?.payment?.entity?.id || '';

      await markWebhookProcessedInPg({
        eventKey,
        eventType,
        paymentId,
        payloadHash: fallbackHash,
      });

      return res.status(200).json({
        received: true,
        status: 'processed',
        eventKey,
        eventType,
      });
    }
  );

  app.use(express.json({ limit: '5mb' }));

  // --- Health & Integration Status ---
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'mubarak-digital-club', timestamp: new Date().toISOString() });
  });

  app.get('/api/integrations/status', async (req: Request, res: Response) => {
    const razorpayKeyId = process.env.RAZORPAY_KEY_ID || '';
    const hasSecret = Boolean(process.env.RAZORPAY_KEY_SECRET);
    const liveKeyBlocked = isRazorpayLiveKey(razorpayKeyId);
    const razorpayConfigured = Boolean(isRazorpayTestKey(razorpayKeyId) && hasSecret && !liveKeyBlocked);
    const webhookConfigured = Boolean(process.env.RAZORPAY_WEBHOOK_SECRET);
    const whatsappConfigured = Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const emailConfigured = Boolean(process.env.RESEND_API_KEY);
    const pgPin = await getAdminPinConfig();
    const adminPinConfigured = Boolean(process.env.ADMIN_PASSCODE || claimedAdminPinHash || pgPin?.pinHash);

    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    const derivedOrigin =
      process.env.URL ||
      (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL' ? process.env.APP_URL : '') ||
      (host ? `${proto}://${host}` : '');

    res.json({
      razorpay: {
        configured: razorpayConfigured,
        webhookConfigured,
        testModeOnly: true,
        liveKeyBlocked,
        keyId: razorpayConfigured ? razorpayKeyId : null,
        status: razorpayConfigured ? 'Configured' : 'Not Configured',
      },
      whatsapp: {
        configured: whatsappConfigured,
        status: whatsappConfigured ? 'Configured' : 'Not Configured',
      },
      email: {
        configured: emailConfigured,
        status: emailConfigured ? 'Configured' : 'Not Configured',
      },
      postgres: {
        configured: isPostgresConfigured(),
        status: isPostgresConfigured() ? 'Configured' : 'Not Configured',
      },
      adminSecurity: {
        pinConfigured: adminPinConfigured,
        envOverride: Boolean(process.env.ADMIN_PASSCODE),
      },
      urls: {
        baseUrl: derivedOrigin || null,
        webhookUrl: derivedOrigin ? `${derivedOrigin.replace(/\/$/, '')}/api/razorpay/webhook` : null,
      },
    });
  });

  // --- Razorpay Order Creation (TEST MODE ONLY) ---
  app.post(
    '/api/razorpay/create-order',
    createRateLimiter(25, 60_000),
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;

      if (!keyId || !keySecret) {
        return res.status(503).json({
          configured: false,
          error:
            'Razorpay TEST credentials (RAZORPAY_KEY_ID starting with rzp_test_ and RAZORPAY_KEY_SECRET) are not configured in server secrets.',
        });
      }

      if (isRazorpayLiveKey(keyId) || !isRazorpayTestKey(keyId)) {
        return res.status(403).json({
          configured: false,
          error:
            'LIVE Razorpay keys are blocked. Only Razorpay TEST MODE keys (rzp_test_...) are permitted.',
        });
      }

      const { amountInr, purpose, referenceId, receipt } = req.body || {};
      const numericAmount = Number(amountInr);
      if (!Number.isFinite(numericAmount) || numericAmount < 1 || numericAmount > 5_000_000) {
        return res.status(400).json({ error: 'Invalid payment amount (minimum ₹1 for Razorpay checkout).' });
      }
      if (typeof purpose !== 'string' || typeof referenceId !== 'string' || !referenceId.trim()) {
        return res.status(400).json({ error: 'Missing payment purpose or reference ID.' });
      }

      const safeReceipt =
        typeof receipt === 'string' && receipt.trim()
          ? receipt.trim().slice(0, 40)
          : `MDC_${Date.now().toString(36).toUpperCase()}`;

      try {
        const authString = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authString}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: Math.round(numericAmount * 100),
            currency: 'INR',
            receipt: safeReceipt,
            notes: {
              userId: req.authUser?.uid || '',
              purpose: purpose.slice(0, 40),
              referenceId: referenceId.slice(0, 80),
            },
          }),
        });

        const rzpJson = (await rzpResponse.json()) as Record<string, unknown>;
        if (!rzpResponse.ok) {
          return res.status(rzpResponse.status).json({
            configured: true,
            error: 'Razorpay order creation failed.',
            details: rzpJson,
          });
        }

        if (typeof rzpJson.id === 'string' && req.authUser?.uid) {
          createdRazorpayOrders.set(rzpJson.id, {
            uid: req.authUser.uid,
            amountInr: numericAmount,
            purpose: purpose.slice(0, 40),
            referenceId: referenceId.slice(0, 80),
            createdAt: new Date().toISOString(),
          });
          await saveRazorpayOrderBinding({
            orderId: rzpJson.id,
            uid: req.authUser.uid,
            amountInr: numericAmount,
            purpose: purpose.slice(0, 40),
            referenceId: referenceId.slice(0, 80),
          });
        }

        return res.json({
          configured: true,
          keyId,
          order: rzpJson,
        });
      } catch (err) {
        return res.status(502).json({
          configured: true,
          error: err instanceof Error ? err.message : 'Unable to reach Razorpay API.',
        });
      }
    }
  );

  // --- Razorpay Payment Signature Verification (TEST MODE ONLY) ---
  app.post(
    '/api/razorpay/verify-payment',
    createRateLimiter(25, 60_000),
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keyId || !keySecret) {
        return res.status(503).json({
          configured: false,
          verified: false,
          error: 'Razorpay TEST credentials are not configured on the server.',
        });
      }
      if (isRazorpayLiveKey(keyId) || !isRazorpayTestKey(keyId)) {
        return res.status(403).json({
          configured: false,
          verified: false,
          error: 'LIVE Razorpay keys are blocked. Only Razorpay TEST MODE keys (rzp_test_...) are permitted.',
        });
      }

      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
      if (
        typeof razorpay_order_id !== 'string' ||
        typeof razorpay_payment_id !== 'string' ||
        typeof razorpay_signature !== 'string' ||
        !/^order_[A-Za-z0-9]+$/.test(razorpay_order_id) ||
        !/^pay_[A-Za-z0-9]+$/.test(razorpay_payment_id) ||
        !razorpay_signature
      ) {
        return res.status(400).json({ verified: false, error: 'Missing or malformed Razorpay verification fields.' });
      }

      const uid = req.authUser?.uid || '';
      const trackedOrder =
        createdRazorpayOrders.get(razorpay_order_id) || (await getRazorpayOrderBinding(razorpay_order_id));
      if (trackedOrder && trackedOrder.uid !== uid) {
        return res.status(403).json({ verified: false, error: 'Order ownership mismatch.' });
      }

      const pgExisting = await findVerifiedTransactionByPaymentId(razorpay_payment_id);
      if (pgExisting && pgExisting.status === 'verified') {
        if (pgExisting.userId !== uid || pgExisting.razorpayOrderId !== razorpay_order_id) {
          return res.status(409).json({ verified: false, error: 'Duplicate payment ID conflict.' });
        }
        const replayToken = crypto
          .createHmac('sha256', SERVER_SIGNING_SECRET)
          .update(`${razorpay_order_id}|${razorpay_payment_id}|${pgExisting.userId}`)
          .digest('hex');
        return res.json({
          verified: true,
          duplicate: true,
          razorpayOrderId: razorpay_order_id,
          razorpayPaymentId: razorpay_payment_id,
          verificationToken: replayToken,
        });
      }

      if (verifiedPaymentIds.has(razorpay_payment_id)) {
        const existing = verifiedPaymentIds.get(razorpay_payment_id)!;
        if (existing.uid !== uid || existing.orderId !== razorpay_order_id) {
          return res.status(409).json({ verified: false, error: 'Duplicate payment ID conflict.' });
        }
        const replayToken = crypto
          .createHmac('sha256', SERVER_SIGNING_SECRET)
          .update(`${razorpay_order_id}|${razorpay_payment_id}|${existing.uid}`)
          .digest('hex');
        return res.json({
          verified: true,
          duplicate: true,
          razorpayOrderId: razorpay_order_id,
          razorpayPaymentId: razorpay_payment_id,
          verificationToken: replayToken,
        });
      }

      if (
        !verifyRazorpayPaymentSignature({
          orderId: razorpay_order_id,
          paymentId: razorpay_payment_id,
          signature: razorpay_signature,
          keySecret,
        })
      ) {
        return res.status(400).json({ verified: false, error: 'Invalid payment signature.' });
      }

      verifiedPaymentIds.set(razorpay_payment_id, {
        orderId: razorpay_order_id,
        uid,
        verifiedAt: new Date().toISOString(),
      });

      const verificationToken = crypto
        .createHmac('sha256', SERVER_SIGNING_SECRET)
        .update(`${razorpay_order_id}|${razorpay_payment_id}|${uid}`)
        .digest('hex');

      return res.json({
        verified: true,
        duplicate: false,
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        verificationToken,
      });
    }
  );

  // --- Official WhatsApp Business Cloud API (Staff/Admin Only) ---
  app.post(
    '/api/whatsapp/send',
    createRateLimiter(20, 60_000),
    requireAuth,
    requireStaffOrAdmin,
    async (req: AuthedRequest, res: Response) => {
      const { to, templateName, languageCode, body, consentConfirmed } = req.body || {};
      if (consentConfirmed !== true) {
        return res.status(400).json({
          sent: false,
          status: 'Blocked',
          error: 'Customer WhatsApp opt-in consent is required before sending messages.',
        });
      }
      if (typeof to !== 'string' || !/^\+?[1-9]\d{7,14}$/.test(to.replace(/[\s\-()]/g, ''))) {
        return res.status(400).json({
          sent: false,
          status: 'Invalid Recipient',
          error: 'Recipient phone number must be a valid international phone number.',
        });
      }
      try {
        const result = await sendWhatsAppMessage({ to, templateName, languageCode, body });
        if (result.httpStatus) {
          return res.status(result.httpStatus).json(result);
        }
        return res.json(result);
      } catch (err) {
        return res.status(502).json({
          configured: true,
          sent: false,
          status: 'Failed',
          error: err instanceof Error ? err.message : 'Unable to reach WhatsApp Cloud API.',
        });
      }
    }
  );

  // --- Email Notification Integration (Staff/Admin Only) ---
  app.post(
    '/api/email/send',
    createRateLimiter(20, 60_000),
    requireAuth,
    requireStaffOrAdmin,
    async (req: AuthedRequest, res: Response) => {
      const { to, subject, text } = req.body || {};
      if (typeof to !== 'string' || !to.includes('@') || typeof subject !== 'string' || !subject.trim()) {
        return res.status(400).json({ sent: false, status: 'Invalid Input', error: 'Invalid recipient or subject.' });
      }
      try {
        const result = await sendResendEmail({ to, subject, text: String(text || '') });
        if (result.httpStatus) {
          return res.status(result.httpStatus).json(result);
        }
        return res.json(result);
      } catch (err) {
        return res.status(502).json({
          configured: true,
          sent: false,
          status: 'Failed',
          error: err instanceof Error ? err.message : 'Email provider request failed.',
        });
      }
    }
  );

  // --- Transactional Notification Dispatcher (Welcome, Payment Receipt, Membership, Order/Project Updates) ---
  app.post(
    '/api/notifications/dispatch',
    createRateLimiter(25, 60_000),
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const user = req.authUser!;
      const { recipientEmail, recipientPhone, whatsappConsent, subject, body, templateName } = req.body || {};
      const isPrivileged = await isCallerStaffOrAdmin(user, false);
      const targetEmail =
        typeof recipientEmail === 'string' && recipientEmail.trim()
          ? recipientEmail.trim()
          : user.email;

      if (!isPrivileged && targetEmail.toLowerCase() !== user.email.toLowerCase()) {
        return res.status(403).json({ error: 'Cannot dispatch notifications to another customer.' });
      }

      let emailResult: Record<string, unknown> | null = null;
      let whatsappResult: Record<string, unknown> | null = null;

      if (targetEmail && targetEmail.includes('@') && typeof subject === 'string' && subject.trim()) {
        try {
          emailResult = await sendResendEmail({
            to: targetEmail,
            subject: subject.trim(),
            text: String(body || ''),
          });
        } catch (err) {
          emailResult = { sent: false, error: err instanceof Error ? err.message : 'Email failed' };
        }
      }

      if (
        whatsappConsent === true &&
        typeof recipientPhone === 'string' &&
        /^\+?[1-9]\d{7,14}$/.test(recipientPhone.replace(/[\s\-()]/g, ''))
      ) {
        try {
          whatsappResult = await sendWhatsAppMessage({
            to: recipientPhone,
            templateName: typeof templateName === 'string' ? templateName : undefined,
            body: String(body || subject || ''),
          });
        } catch (err) {
          whatsappResult = { sent: false, error: err instanceof Error ? err.message : 'WhatsApp failed' };
        }
      }

      return res.json({ email: emailResult, whatsapp: whatsappResult });
    }
  );

  // --- Admin Secondary Security PIN Setup & Verification (Admin Only + Persistent + Lockout) ---
  app.get('/api/admin/security-status', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const envConfigured = Boolean(process.env.ADMIN_PASSCODE);
    const pgPin = await getAdminPinConfig();
    res.json({
      pinConfigured: envConfigured || Boolean(claimedAdminPinHash) || Boolean(pgPin?.pinHash),
      envOverride: envConfigured,
      claimedByCurrentUser:
        claimedAdminUid === req.authUser?.uid || pgPin?.claimedByUid === req.authUser?.uid,
    });
  });

  app.post(
    '/api/admin/setup-pin',
    createRateLimiter(10, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      if (process.env.ADMIN_PASSCODE) {
        return res.status(409).json({ error: 'Admin passcode is managed via server environment secret.' });
      }
      const pgPin = await getAdminPinConfig();
      if (claimedAdminPinHash || pgPin?.pinHash) {
        return res.status(409).json({ error: 'First-admin PIN has already been configured.' });
      }
      const { pin } = req.body || {};
      if (typeof pin !== 'string' || pin.trim().length < 6 || pin.trim().length > 64) {
        return res.status(400).json({ error: 'Security PIN must be between 6 and 64 characters.' });
      }
      const hash = hashPinScrypt(pin.trim());
      claimedAdminPinHash = hash;
      claimedAdminUid = req.authUser!.uid;
      await saveAdminPinHash(hash, req.authUser!.uid);
      await writeServerAuditLog({
        actorUid: req.authUser!.uid,
        actorEmail: req.authUser!.email,
        actorRole: 'Admin',
        action: 'ADMIN_PIN_CONFIGURED',
        targetCollection: 'admin_security_config',
        targetId: 'primary',
        summary: 'Admin secondary scrypt security PIN configured.',
      });
      return res.json({ configured: true, message: 'Admin security PIN configured.' });
    }
  );

  app.post(
    '/api/admin/verify-pin',
    createRateLimiter(15, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const attemptKey = `pin:${req.authUser!.uid}`;
      const memLock = memoryPinFailures.get(attemptKey);
      if (memLock && memLock.lockedUntil > Date.now()) {
        return res.status(429).json({
          verified: false,
          error: `Too many failed PIN attempts. Try again in ${Math.ceil((memLock.lockedUntil - Date.now()) / 1000)}s.`,
        });
      }
      const dbLock = await checkAttemptLock(attemptKey);
      if (dbLock.locked) {
        return res.status(429).json({
          verified: false,
          error: `Too many failed PIN attempts. Try again in ${dbLock.retryAfterSec}s.`,
        });
      }

      const { pin } = req.body || {};
      if (typeof pin !== 'string' || !pin) {
        return res.status(400).json({ verified: false, error: 'PIN is required.' });
      }

      let ok = false;
      const envPasscode = process.env.ADMIN_PASSCODE;
      if (envPasscode) {
        const provided = Buffer.from(pin, 'utf8');
        const expected = Buffer.from(envPasscode, 'utf8');
        ok = provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
      } else {
        const pgPin = await getAdminPinConfig();
        const storedHash = pgPin?.pinHash || claimedAdminPinHash;
        if (!storedHash) {
          return res.status(404).json({ verified: false, error: 'Admin PIN has not been configured yet.' });
        }
        ok = verifyPinScrypt(pin, storedHash);
      }

      if (!ok) {
        const prev = memoryPinFailures.get(attemptKey)?.count || 0;
        const next = prev + 1;
        memoryPinFailures.set(attemptKey, {
          count: next,
          lockedUntil: next >= 5 ? Date.now() + 15 * 60_000 : 0,
        });
        await recordAuthFailure(attemptKey, 5, 15);
        await writeServerAuditLog({
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          actorRole: 'Admin',
          action: 'ADMIN_PIN_FAILED',
          targetCollection: 'auth_attempts',
          targetId: attemptKey,
          summary: `Failed admin PIN verification attempt (${next}/5).`,
        });
        return res.status(401).json({ verified: false, error: 'Invalid admin PIN.' });
      }

      memoryPinFailures.delete(attemptKey);
      await clearAuthFailure(attemptKey);
      return res.json({ verified: true });
    }
  );

  // --- PostgreSQL Sync, Automated Snapshot, Backup, Restore & ZIP Export ---
  app.post(
    '/api/db/sync-record',
    createRateLimiter(60, 60_000),
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (!isPostgresConfigured()) {
        return res.json({ synced: false, configured: false });
      }
      const user = req.authUser!;
      const body = (req.body || {}) as SyncDatasetPayload;
      const isPrivileged = await isCallerStaffOrAdmin(user, false);

      // Non-staff users can only sync records belonging strictly to their own uid
      const filterOwned = (rows?: Array<Record<string, unknown>>, ownerField = 'userId') =>
        (rows || []).filter((r) => isPrivileged || r[ownerField] === user.uid);

      const safePayload: SyncDatasetPayload = {
        users: filterOwned(body.users, 'uid'),
        memberships: filterOwned(body.memberships),
        orders: filterOwned(body.orders),
        projects: filterOwned(body.projects),
        transactions: filterOwned(body.transactions),
        refunds: filterOwned(body.refunds),
        creditWallets: filterOwned(body.creditWallets),
        creditLedger: filterOwned(body.creditLedger),
        tickets: filterOwned(body.tickets),
        messages: filterOwned(body.messages),
        notifications: filterOwned(body.notifications, 'recipientUid'),
        files: filterOwned(body.files, 'ownerId'),
        reviews: filterOwned(body.reviews),
        socialRequests: filterOwned(body.socialRequests),
        plans: isPrivileged ? body.plans : undefined,
        categories: isPrivileged ? body.categories : undefined,
        services: isPrivileged ? body.services : undefined,
        coupons: isPrivileged ? body.coupons : undefined,
        staff: isPrivileged ? body.staff : undefined,
        admins: isPrivileged ? body.admins : undefined,
        auditLogs: isPrivileged ? body.auditLogs : undefined,
        settings: isPrivileged ? body.settings : undefined,
      };

      try {
        const result = await syncRecordsToPostgres(safePayload);
        return res.json({ synced: true, configured: true, syncedCount: result.syncedCount });
      } catch (err) {
        return res.status(500).json({
          synced: false,
          error: err instanceof Error ? err.message : 'Failed to sync records to PostgreSQL.',
        });
      }
    }
  );

  app.get('/api/admin/db/stats', requireAuth, requireAdmin, async (_req: AuthedRequest, res: Response) => {
    try {
      const stats = await getPostgresStats();
      return res.json(stats);
    } catch (err) {
      return res.status(500).json({
        configured: isPostgresConfigured(),
        error: err instanceof Error ? err.message : 'Failed to fetch database stats.',
      });
    }
  });

  app.post(
    '/api/admin/db/sync-all',
    createRateLimiter(15, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const payload = (req.body || {}) as SyncDatasetPayload;
        const result = await syncRecordsToPostgres(payload);
        const autoBackup = await maybeRunAutomatedBackup(req.authUser!.uid);
        await writeServerAuditLog({
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          actorRole: 'Admin',
          action: 'POSTGRES_SYNC_ALL',
          targetCollection: 'postgres',
          targetId: 'full_mirror',
          summary: `Synced ${result.syncedCount} Firestore records to PostgreSQL.`,
        });
        return res.json({
          synced: true,
          syncedCount: result.syncedCount,
          automatedBackupId: autoBackup?.backupId || null,
        });
      } catch (err) {
        return res.status(500).json({
          synced: false,
          error: err instanceof Error ? err.message : 'Full sync failed.',
        });
      }
    }
  );

  app.post(
    '/api/admin/db/backup',
    createRateLimiter(10, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const snapshot = await createPostgresBackupSnapshot({
          createdByUid: req.authUser!.uid,
          triggerType: 'manual',
        });
        await writeServerAuditLog({
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          actorRole: 'Admin',
          action: 'POSTGRES_BACKUP_CREATE',
          targetCollection: 'database_backups',
          targetId: snapshot.backupId,
          summary: `Created manual PostgreSQL backup (${snapshot.recordCount} records).`,
        });
        return res.json(snapshot);
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Backup creation failed.',
        });
      }
    }
  );

  app.get(
    '/api/admin/db/backup/:id/download',
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_\-]/g, '');
      if (!id) return res.status(400).json({ error: 'Invalid backup ID.' });
      try {
        const row = await getPostgresBackupById(id);
        if (!row) return res.status(404).json({ error: 'Backup snapshot not found.' });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="nexscan-backup-${id}.json"`);
        return res.send(JSON.stringify(row.snapshotJson, null, 2));
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to download backup.',
        });
      }
    }
  );

  app.post(
    '/api/admin/db/restore',
    createRateLimiter(5, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const { snapshot, confirmMerge } = req.body || {};
        if (confirmMerge !== true) {
          return res.status(400).json({ error: 'Explicit restore confirmation (confirmMerge: true) is required.' });
        }
        const result = await restorePostgresBackupSnapshot({
          snapshot,
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
        });
        return res.json({ restored: true, syncedCount: result.syncedCount });
      } catch (err) {
        return res.status(400).json({
          restored: false,
          error: err instanceof Error ? err.message : 'Restore failed.',
        });
      }
    }
  );

  app.get(
    '/api/admin/export-zip',
    createRateLimiter(5, 60_000),
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const { buffer, fileCount } = await generateProjectZipBuffer(process.cwd());
        await writeServerAuditLog({
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          actorRole: 'Admin',
          action: 'PROJECT_ZIP_EXPORT',
          targetCollection: 'system',
          targetId: 'nexscan-pro-production.zip',
          summary: `Exported secret-scrubbed production source ZIP (${fileCount} files).`,
        });
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="nexscan-pro-production.zip"');
        res.setHeader('X-Export-File-Count', String(fileCount));
        return res.send(buffer);
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to generate production ZIP export.',
        });
      }
    }
  );

  return app;
}
