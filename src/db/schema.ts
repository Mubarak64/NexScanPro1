import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  phone: text('phone').default(''),
  photoUrl: text('photo_url').default(''),
  status: text('status').notNull().default('active'),
  role: text('role').notNull().default('customer'),
  whatsappConsent: boolean('whatsapp_consent').notNull().default(false),
  companyName: text('company_name').default(''),
  instagramHandle: text('instagram_handle').default(''),
  linkedinUrl: text('linkedin_url').default(''),
  youtubeChannel: text('youtube_channel').default(''),
  websiteUrl: text('website_url').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const admins = pgTable('admins', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  role: text('role').notNull().default('Admin'),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const staff = pgTable('staff', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const plans = pgTable('plans', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  billingCycle: text('billing_cycle').notNull(),
  durationDays: integer('duration_days').notNull(),
  priceInr: integer('price_inr').notNull(),
  creditsIncluded: integer('credits_included').notNull(),
  includedServices: jsonb('included_services').$type<string[]>().notNull().default([]),
  usageLimit: text('usage_limit').default(''),
  revisionLimit: integer('revision_limit').notNull().default(2),
  supportPriority: text('support_priority').notNull().default('Standard'),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const memberships = pgTable('memberships', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  userEmail: text('user_email').default(''),
  userName: text('user_name').default(''),
  planId: text('plan_id').notNull(),
  planName: text('plan_name').notNull(),
  status: text('status').notNull(),
  pricePaidInr: integer('price_paid_inr').notNull(),
  creditsGranted: integer('credits_granted').notNull(),
  startDate: text('start_date').notNull(),
  expiryDate: text('expiry_date').notNull(),
  transactionId: text('transaction_id').default(''),
  actionType: text('action_type').default('purchase'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  description: text('description').default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const services = pgTable('services', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  categoryId: text('category_id').notNull(),
  categoryName: text('category_name').notNull(),
  thumbnailUrl: text('thumbnail_url').default(''),
  priceInr: integer('price_inr').notNull(),
  creditCost: integer('credit_cost').notNull(),
  deliveryDays: integer('delivery_days').notNull(),
  fulfillmentMode: text('fulfillment_mode').notNull().default('online_digital'),
  requiredInfo: text('required_info').default(''),
  eligiblePlans: jsonb('eligible_plans').$type<string[]>().notNull().default([]),
  revisionLimit: integer('revision_limit').notNull().default(2),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  orderNumber: text('order_number').notNull(),
  userId: text('user_id').notNull(),
  userName: text('user_name').default(''),
  userEmail: text('user_email').default(''),
  serviceId: text('service_id').notNull(),
  serviceName: text('service_name').notNull(),
  categoryName: text('category_name').default(''),
  status: text('status').notNull(),
  requirements: text('requirements').notNull(),
  referenceLinks: text('reference_links').default(''),
  quotationInr: integer('quotation_inr').default(0),
  amountPaidInr: integer('amount_paid_inr').default(0),
  creditsUsed: integer('credits_used').default(0),
  paymentMethod: text('payment_method').default('pending'),
  transactionId: text('transaction_id').default(''),
  assignedStaffId: text('assigned_staff_id').default(''),
  assignedStaffName: text('assigned_staff_name').default(''),
  revisionCount: integer('revision_count').notNull().default(0),
  maxRevisions: integer('max_revisions').notNull().default(2),
  revisionNotes: text('revision_notes').default(''),
  deliverableNotes: text('deliverable_notes').default(''),
  deliverableUrls: jsonb('deliverable_urls').$type<string[]>().notNull().default([]),
  requestNonce: text('request_nonce').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  projectNumber: text('project_number').notNull(),
  userId: text('user_id').notNull(),
  userName: text('user_name').default(''),
  userEmail: text('user_email').default(''),
  title: text('title').notNull(),
  projectType: text('project_type').notNull(),
  description: text('description').notNull(),
  budgetRange: text('budget_range').default(''),
  referenceLinks: text('reference_links').default(''),
  quotationInr: integer('quotation_inr').default(0),
  amountPaidInr: integer('amount_paid_inr').default(0),
  status: text('status').notNull(),
  assignedStaffId: text('assigned_staff_id').default(''),
  assignedStaffName: text('assigned_staff_name').default(''),
  deadline: text('deadline').default(''),
  milestones: jsonb('milestones').$type<Array<Record<string, unknown>>>().notNull().default([]),
  feedbackNotes: text('feedback_notes').default(''),
  revisionCount: integer('revision_count').default(0),
  finalDeliveryUrls: jsonb('final_delivery_urls').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const transactions = pgTable('transactions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  userEmail: text('user_email').default(''),
  userName: text('user_name').default(''),
  purpose: text('purpose').notNull(),
  referenceId: text('reference_id').notNull(),
  amountInr: integer('amount_inr').notNull(),
  discountInr: integer('discount_inr').default(0),
  couponCode: text('coupon_code').default(''),
  currency: text('currency').notNull().default('INR'),
  gateway: text('gateway').notNull(),
  razorpayOrderId: text('razorpay_order_id').default(''),
  razorpayPaymentId: text('razorpay_payment_id').default(''),
  verificationToken: text('verification_token').default(''),
  status: text('status').notNull(),
  receiptNumber: text('receipt_number').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const refunds = pgTable('refunds', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  userEmail: text('user_email').default(''),
  transactionId: text('transaction_id').notNull(),
  referenceType: text('reference_type').notNull(),
  referenceId: text('reference_id').notNull(),
  amountInr: integer('amount_inr').notNull(),
  creditsToRestore: integer('credits_to_restore').default(0),
  reason: text('reason').notNull(),
  status: text('status').notNull(),
  adminNotes: text('admin_notes').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const creditWallets = pgTable('credit_wallets', {
  userId: text('user_id').primaryKey(),
  availableCredits: integer('available_credits').notNull().default(0),
  usedCredits: integer('used_credits').notNull().default(0),
  totalEarnedCredits: integer('total_earned_credits').notNull().default(0),
  expiryDate: text('expiry_date').default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const creditLedger = pgTable('credit_ledger', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  type: text('type').notNull(),
  amount: integer('amount').notNull(),
  balanceAfter: integer('balance_after').notNull(),
  referenceType: text('reference_type').default(''),
  referenceId: text('reference_id').default(''),
  idempotencyKey: text('idempotency_key').notNull(),
  description: text('description').notNull(),
  actorUid: text('actor_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tickets = pgTable('tickets', {
  id: text('id').primaryKey(),
  ticketNumber: text('ticket_number').notNull(),
  userId: text('user_id').notNull(),
  userName: text('user_name').default(''),
  userEmail: text('user_email').default(''),
  category: text('category').notNull(),
  subject: text('subject').notNull(),
  description: text('description').notNull(),
  priority: text('priority').notNull(),
  status: text('status').notNull(),
  assignedStaffId: text('assigned_staff_id').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  threadType: text('thread_type').notNull(),
  threadId: text('thread_id').notNull(),
  userId: text('user_id').notNull(),
  senderUid: text('sender_uid').notNull(),
  senderName: text('sender_name').notNull(),
  senderRole: text('sender_role').notNull(),
  body: text('body').notNull(),
  channel: text('channel').notNull(),
  deliveryStatus: text('delivery_status').default(''),
  templateName: text('template_name').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: text('id').primaryKey(),
  recipientUid: text('recipient_uid').notNull(),
  recipientRole: text('recipient_role').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category').default(''),
  read: boolean('read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const files = pgTable('files', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  contextType: text('context_type').notNull(),
  contextId: text('context_id').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storagePath: text('storage_path').default(''),
  downloadUrl: text('download_url').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const coupons = pgTable('coupons', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull(),
  discountValue: integer('discount_value').notNull(),
  minOrderInr: integer('min_order_inr').notNull(),
  eligiblePlanIds: jsonb('eligible_plan_ids').$type<string[]>().notNull().default([]),
  maxUses: integer('max_uses').notNull(),
  usedCount: integer('used_count').notNull().default(0),
  expiryDate: text('expiry_date').default(''),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const reviews = pgTable('reviews', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  userName: text('user_name').notNull(),
  serviceId: text('service_id').notNull(),
  orderId: text('order_id').notNull(),
  rating: integer('rating').notNull(),
  comment: text('comment').notNull(),
  approved: boolean('approved').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  targetCollection: text('target_collection').notNull(),
  targetId: text('target_id').notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const socialRequests = pgTable('social_requests', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  userName: text('user_name').default(''),
  platform: text('platform').notNull(),
  requestType: text('request_type').notNull(),
  title: text('title').notNull(),
  brief: text('brief').notNull(),
  scheduledDate: text('scheduled_date').default(''),
  captionDraft: text('caption_draft').default(''),
  assetUrl: text('asset_url').default(''),
  reportSummary: text('report_summary').default(''),
  status: text('status').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const settings = pgTable('settings', {
  id: text('id').primaryKey(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const razorpayOrders = pgTable('razorpay_orders', {
  orderId: text('order_id').primaryKey(),
  uid: text('uid').notNull(),
  amountInr: integer('amount_inr').notNull(),
  purpose: text('purpose').notNull(),
  referenceId: text('reference_id').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const processedWebhooks = pgTable('processed_webhooks', {
  eventKey: text('event_key').primaryKey(),
  eventType: text('event_type').notNull(),
  paymentId: text('payment_id').default(''),
  payloadHash: text('payload_hash').notNull(),
  processedAt: timestamp('processed_at').defaultNow().notNull(),
});

export const authAttempts = pgTable('auth_attempts', {
  attemptKey: text('attempt_key').primaryKey(),
  failedCount: integer('failed_count').notNull().default(0),
  lockedUntil: timestamp('locked_until'),
  lastAttemptAt: timestamp('last_attempt_at').defaultNow().notNull(),
});

export const adminSecurityConfig = pgTable('admin_security_config', {
  id: text('id').primaryKey(),
  pinHash: text('pin_hash').notNull(),
  claimedByUid: text('claimed_by_uid').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const databaseBackups = pgTable('database_backups', {
  id: text('id').primaryKey(),
  createdByUid: text('created_by_uid').notNull(),
  triggerType: text('trigger_type').notNull().default('manual'),
  checksumSha256: text('checksum_sha256').notNull(),
  recordCount: integer('record_count').notNull().default(0),
  snapshotJson: jsonb('snapshot_json').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
