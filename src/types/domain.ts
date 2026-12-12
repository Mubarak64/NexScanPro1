export type BillingCycle = 'monthly' | 'yearly';
export type SupportPriority = 'Standard' | 'Priority' | 'Dedicated' | 'VIP Concierge';
export type StaffRole = 'Super Admin' | 'Admin' | 'Manager' | 'Service Staff' | 'Support Staff';

export type OrderStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Quotation Sent'
  | 'Awaiting Payment'
  | 'Confirmed'
  | 'Assigned'
  | 'In Progress'
  | 'Revision Requested'
  | 'Completed'
  | 'Cancelled'
  | 'Refunded';

export type ProjectStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Quotation Sent'
  | 'Awaiting Payment'
  | 'Confirmed'
  | 'In Progress'
  | 'Revision Requested'
  | 'Completed'
  | 'Cancelled';

export type TicketStatus = 'Open' | 'In Progress' | 'Waiting for Customer' | 'Resolved' | 'Closed';
export type TicketPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export type SocialPlatform = 'Instagram' | 'LinkedIn' | 'YouTube' | 'X' | 'Facebook';
export type SocialRequestType =
  | 'Post Design'
  | 'Caption Writing'
  | 'Content Calendar'
  | 'Profile Optimization'
  | 'Monthly Package'
  | 'Performance Report';

export type SocialStatus =
  | 'Requested'
  | 'In Design'
  | 'Awaiting Approval'
  | 'Approved'
  | 'Changes Requested'
  | 'Delivered';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  photoURL?: string;
  status: 'active' | 'suspended';
  whatsappConsent: boolean;
  companyName?: string;
  instagramHandle?: string;
  linkedinUrl?: string;
  youtubeChannel?: string;
  websiteUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminMember {
  uid: string;
  email: string;
  name: string;
  role: 'Super Admin' | 'Admin';
  status: 'active' | 'inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffMember {
  uid: string;
  email: string;
  name: string;
  role: StaffRole;
  permissions: string[];
  status: 'active' | 'inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MembershipPlan {
  id: string;
  name: string;
  description: string;
  billingCycle: BillingCycle;
  durationDays: number;
  priceInr: number;
  creditsIncluded: number;
  includedServices?: string[];
  usageLimit?: string;
  revisionLimit: number;
  supportPriority: SupportPriority;
  active: boolean;
  sortOrder?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Membership {
  id: string;
  userId: string;
  userEmail?: string;
  userName?: string;
  planId: string;
  planName: string;
  status: 'active' | 'expired' | 'cancelled' | 'pending';
  pricePaidInr: number;
  creditsGranted: number;
  startDate: string;
  expiryDate: string;
  transactionId?: string;
  actionType?: 'purchase' | 'upgrade' | 'downgrade' | 'renewal' | 'admin_activation' | 'admin_extension';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceCategory {
  id: string;
  name: string;
  slug: string;
  description?: string;
  sortOrder?: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceItem {
  id: string;
  name: string;
  description: string;
  categoryId: string;
  categoryName: string;
  thumbnailUrl?: string;
  priceInr: number;
  creditCost: number;
  deliveryDays: number;
  fulfillmentMode?: 'online_digital' | 'managed_custom';
  requiredInfo?: string;
  eligiblePlans?: string[];
  revisionLimit: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceOrder {
  id: string;
  orderNumber: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  serviceId: string;
  serviceName: string;
  categoryName?: string;
  status: OrderStatus;
  requirements: string;
  referenceLinks?: string;
  quotationInr?: number;
  amountPaidInr?: number;
  creditsUsed?: number;
  paymentMethod?: 'pending' | 'credits' | 'razorpay' | 'manual';
  transactionId?: string;
  assignedStaffId?: string;
  assignedStaffName?: string;
  revisionCount: number;
  maxRevisions: number;
  revisionNotes?: string;
  deliverableNotes?: string;
  deliverableUrls?: string[];
  requestNonce?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectMilestone {
  id: string;
  title: string;
  status: 'Pending' | 'In Progress' | 'Completed';
  dueDate: string;
}

export interface WebAppProject {
  id: string;
  projectNumber: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  title: string;
  projectType: string;
  description: string;
  budgetRange?: string;
  referenceLinks?: string;
  quotationInr?: number;
  amountPaidInr?: number;
  status: ProjectStatus;
  assignedStaffId?: string;
  assignedStaffName?: string;
  deadline?: string;
  milestones?: ProjectMilestone[];
  feedbackNotes?: string;
  revisionCount?: number;
  finalDeliveryUrls?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Transaction {
  id: string;
  userId: string;
  userEmail?: string;
  userName?: string;
  purpose: 'membership' | 'order' | 'project' | 'credit_topup';
  referenceId: string;
  amountInr: number;
  discountInr?: number;
  couponCode?: string;
  currency: string;
  gateway: 'razorpay' | 'credits' | 'manual';
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  verificationToken?: string;
  status: 'created' | 'verified' | 'pending_manual' | 'failed' | 'refunded';
  receiptNumber: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RefundRequest {
  id: string;
  userId: string;
  userEmail?: string;
  transactionId: string;
  referenceType: 'membership' | 'order' | 'project';
  referenceId: string;
  amountInr: number;
  creditsToRestore?: number;
  reason: string;
  status: 'requested' | 'approved' | 'processed' | 'rejected';
  adminNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CreditWallet {
  userId: string;
  availableCredits: number;
  usedCredits: number;
  totalEarnedCredits: number;
  expiryDate?: string;
  updatedAt?: unknown;
}

export interface CreditLedgerEntry {
  id: string;
  userId: string;
  type: 'credit_grant' | 'service_deduction' | 'refund_credit' | 'admin_adjustment' | 'expiry';
  amount: number;
  balanceAfter: number;
  referenceType?: string;
  referenceId?: string;
  idempotencyKey: string;
  description: string;
  actorUid: string;
  createdAt?: unknown;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  category: string;
  subject: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  assignedStaffId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Message {
  id: string;
  threadType: 'ticket' | 'order' | 'project' | 'whatsapp';
  threadId: string;
  userId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'customer' | 'admin' | 'staff' | 'system';
  body: string;
  channel: 'portal' | 'whatsapp' | 'email';
  deliveryStatus?: string;
  templateName?: string;
  createdAt?: unknown;
}

export interface Notification {
  id: string;
  recipientUid: string;
  recipientRole: 'customer' | 'admin';
  title: string;
  body: string;
  category?: string;
  read: boolean;
  createdAt?: unknown;
}

export interface FileAsset {
  id: string;
  ownerId: string;
  contextType: 'order' | 'project' | 'ticket' | 'deliverable' | 'profile';
  contextId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath?: string;
  downloadUrl: string;
  createdAt?: unknown;
}

export interface Coupon {
  id: string;
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderInr: number;
  eligiblePlanIds?: string[];
  maxUses: number;
  usedCount: number;
  expiryDate?: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceReview {
  id: string;
  userId: string;
  userName: string;
  serviceId: string;
  orderId: string;
  rating: number;
  comment: string;
  approved: boolean;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

export interface SocialRequest {
  id: string;
  userId: string;
  userName?: string;
  platform: SocialPlatform;
  requestType: SocialRequestType;
  title: string;
  brief: string;
  scheduledDate?: string;
  captionDraft?: string;
  assetUrl?: string;
  reportSummary?: string;
  status: SocialStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface SiteSettings {
  id: string;
  siteName: string;
  tagline?: string;
  description?: string;
  logoUrl?: string;
  faviconUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  defaultTheme?: 'dark' | 'light';
  contactEmail?: string;
  supportPhone?: string;
  whatsappNumber?: string;
  currency: string;
  taxPercent: number;
  allowManualPayment?: boolean;
  emailNotificationsEnabled?: boolean;
  whatsappNotificationsEnabled?: boolean;
  socialLinks?: {
    instagram?: string;
    linkedin?: string;
    youtube?: string;
    x?: string;
  };
  heroTitle?: string;
  heroSubtitle?: string;
  aboutContent?: string;
  faqItems?: FaqItem[];
  termsContent?: string;
  privacyContent?: string;
  refundContent?: string;
  updatedAt?: unknown;
}

export interface IntegrationStatus {
  razorpay: {
    configured: boolean;
    webhookConfigured: boolean;
    testModeOnly?: boolean;
    liveKeyBlocked?: boolean;
    keyId: string | null;
    status: 'Configured' | 'Not Configured';
  };
  whatsapp: {
    configured: boolean;
    status: 'Configured' | 'Not Configured';
  };
  email: {
    configured: boolean;
    status: 'Configured' | 'Not Configured';
  };
  postgres?: {
    configured: boolean;
    status: 'Configured' | 'Not Configured';
  };
  adminSecurity: {
    pinConfigured: boolean;
    envOverride: boolean;
  };
  urls?: {
    baseUrl: string | null;
    webhookUrl: string | null;
  };
}

export interface PostgresBackupMeta {
  id: string;
  createdByUid: string;
  triggerType: string;
  checksumSha256: string;
  recordCount: number;
  createdAt: string;
}

export interface PostgresStats {
  configured: boolean;
  counts: Record<string, number>;
  backups: PostgresBackupMeta[];
}

export const STAFF_ROLE_PERMISSIONS: Record<StaffRole, string[]> = {
  'Super Admin': [
    'customers', 'memberships', 'plans', 'services', 'categories', 'orders',
    'projects', 'payments', 'refunds', 'credits', 'whatsapp', 'support',
    'coupons', 'notifications', 'team', 'reports', 'settings', 'security', 'audit_logs',
  ],
  Admin: [
    'customers', 'memberships', 'plans', 'services', 'categories', 'orders',
    'projects', 'payments', 'refunds', 'credits', 'whatsapp', 'support',
    'coupons', 'notifications', 'reports', 'settings',
  ],
  Manager: [
    'customers', 'memberships', 'orders', 'projects', 'payments', 'credits',
    'whatsapp', 'support', 'reports',
  ],
  'Service Staff': ['orders', 'projects', 'notifications'],
  'Support Staff': ['tickets', 'support', 'whatsapp', 'customers', 'notifications'],
};

export const MAX_LEN = {
  id: 128,
  displayName: 120,
  email: 200,
  phone: 30,
  url: 500,
  longUrl: 1000,
  shortText: 160,
  description: 2000,
  longDescription: 5000,
  requirements: 4000,
  notes: 2000,
  message: 4000,
};
