CREATE TABLE "admin_security_config" (
	"id" text PRIMARY KEY NOT NULL,
	"pin_hash" text NOT NULL,
	"claimed_by_uid" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admins" (
	"uid" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT 'Admin' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_uid" text NOT NULL,
	"actor_email" text NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"target_collection" text NOT NULL,
	"target_id" text NOT NULL,
	"summary" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_attempts" (
	"attempt_key" text PRIMARY KEY NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp,
	"last_attempt_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text DEFAULT '',
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"discount_type" text NOT NULL,
	"discount_value" integer NOT NULL,
	"min_order_inr" integer NOT NULL,
	"eligible_plan_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"max_uses" integer NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"expiry_date" text DEFAULT '',
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "credit_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"amount" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"reference_type" text DEFAULT '',
	"reference_id" text DEFAULT '',
	"idempotency_key" text NOT NULL,
	"description" text NOT NULL,
	"actor_uid" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credit_wallets" (
	"user_id" text PRIMARY KEY NOT NULL,
	"available_credits" integer DEFAULT 0 NOT NULL,
	"used_credits" integer DEFAULT 0 NOT NULL,
	"total_earned_credits" integer DEFAULT 0 NOT NULL,
	"expiry_date" text DEFAULT '',
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "database_backups" (
	"id" text PRIMARY KEY NOT NULL,
	"created_by_uid" text NOT NULL,
	"trigger_type" text DEFAULT 'manual' NOT NULL,
	"checksum_sha256" text NOT NULL,
	"record_count" integer DEFAULT 0 NOT NULL,
	"snapshot_json" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"context_type" text NOT NULL,
	"context_id" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_path" text DEFAULT '',
	"download_url" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"user_email" text DEFAULT '',
	"user_name" text DEFAULT '',
	"plan_id" text NOT NULL,
	"plan_name" text NOT NULL,
	"status" text NOT NULL,
	"price_paid_inr" integer NOT NULL,
	"credits_granted" integer NOT NULL,
	"start_date" text NOT NULL,
	"expiry_date" text NOT NULL,
	"transaction_id" text DEFAULT '',
	"action_type" text DEFAULT 'purchase',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" text PRIMARY KEY NOT NULL,
	"thread_type" text NOT NULL,
	"thread_id" text NOT NULL,
	"user_id" text NOT NULL,
	"sender_uid" text NOT NULL,
	"sender_name" text NOT NULL,
	"sender_role" text NOT NULL,
	"body" text NOT NULL,
	"channel" text NOT NULL,
	"delivery_status" text DEFAULT '',
	"template_name" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"recipient_uid" text NOT NULL,
	"recipient_role" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"category" text DEFAULT '',
	"read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" text PRIMARY KEY NOT NULL,
	"order_number" text NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text DEFAULT '',
	"user_email" text DEFAULT '',
	"service_id" text NOT NULL,
	"service_name" text NOT NULL,
	"category_name" text DEFAULT '',
	"status" text NOT NULL,
	"requirements" text NOT NULL,
	"reference_links" text DEFAULT '',
	"quotation_inr" integer DEFAULT 0,
	"amount_paid_inr" integer DEFAULT 0,
	"credits_used" integer DEFAULT 0,
	"payment_method" text DEFAULT 'pending',
	"transaction_id" text DEFAULT '',
	"assigned_staff_id" text DEFAULT '',
	"assigned_staff_name" text DEFAULT '',
	"revision_count" integer DEFAULT 0 NOT NULL,
	"max_revisions" integer DEFAULT 2 NOT NULL,
	"revision_notes" text DEFAULT '',
	"deliverable_notes" text DEFAULT '',
	"deliverable_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"request_nonce" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"billing_cycle" text NOT NULL,
	"duration_days" integer NOT NULL,
	"price_inr" integer NOT NULL,
	"credits_included" integer NOT NULL,
	"included_services" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"usage_limit" text DEFAULT '',
	"revision_limit" integer DEFAULT 2 NOT NULL,
	"support_priority" text DEFAULT 'Standard' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "processed_webhooks" (
	"event_key" text PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"payment_id" text DEFAULT '',
	"payload_hash" text NOT NULL,
	"processed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"project_number" text NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text DEFAULT '',
	"user_email" text DEFAULT '',
	"title" text NOT NULL,
	"project_type" text NOT NULL,
	"description" text NOT NULL,
	"budget_range" text DEFAULT '',
	"reference_links" text DEFAULT '',
	"quotation_inr" integer DEFAULT 0,
	"amount_paid_inr" integer DEFAULT 0,
	"status" text NOT NULL,
	"assigned_staff_id" text DEFAULT '',
	"assigned_staff_name" text DEFAULT '',
	"deadline" text DEFAULT '',
	"milestones" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"feedback_notes" text DEFAULT '',
	"revision_count" integer DEFAULT 0,
	"final_delivery_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "razorpay_orders" (
	"order_id" text PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"amount_inr" integer NOT NULL,
	"purpose" text NOT NULL,
	"reference_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"user_email" text DEFAULT '',
	"transaction_id" text NOT NULL,
	"reference_type" text NOT NULL,
	"reference_id" text NOT NULL,
	"amount_inr" integer NOT NULL,
	"credits_to_restore" integer DEFAULT 0,
	"reason" text NOT NULL,
	"status" text NOT NULL,
	"admin_notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text NOT NULL,
	"service_id" text NOT NULL,
	"order_id" text NOT NULL,
	"rating" integer NOT NULL,
	"comment" text NOT NULL,
	"approved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"category_id" text NOT NULL,
	"category_name" text NOT NULL,
	"thumbnail_url" text DEFAULT '',
	"price_inr" integer NOT NULL,
	"credit_cost" integer NOT NULL,
	"delivery_days" integer NOT NULL,
	"fulfillment_mode" text DEFAULT 'online_digital' NOT NULL,
	"required_info" text DEFAULT '',
	"eligible_plans" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision_limit" integer DEFAULT 2 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text DEFAULT '',
	"platform" text NOT NULL,
	"request_type" text NOT NULL,
	"title" text NOT NULL,
	"brief" text NOT NULL,
	"scheduled_date" text DEFAULT '',
	"caption_draft" text DEFAULT '',
	"asset_url" text DEFAULT '',
	"report_summary" text DEFAULT '',
	"status" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff" (
	"uid" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"ticket_number" text NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text DEFAULT '',
	"user_email" text DEFAULT '',
	"category" text NOT NULL,
	"subject" text NOT NULL,
	"description" text NOT NULL,
	"priority" text NOT NULL,
	"status" text NOT NULL,
	"assigned_staff_id" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"user_email" text DEFAULT '',
	"user_name" text DEFAULT '',
	"purpose" text NOT NULL,
	"reference_id" text NOT NULL,
	"amount_inr" integer NOT NULL,
	"discount_inr" integer DEFAULT 0,
	"coupon_code" text DEFAULT '',
	"currency" text DEFAULT 'INR' NOT NULL,
	"gateway" text NOT NULL,
	"razorpay_order_id" text DEFAULT '',
	"razorpay_payment_id" text DEFAULT '',
	"verification_token" text DEFAULT '',
	"status" text NOT NULL,
	"receipt_number" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"phone" text DEFAULT '',
	"photo_url" text DEFAULT '',
	"status" text DEFAULT 'active' NOT NULL,
	"role" text DEFAULT 'customer' NOT NULL,
	"whatsapp_consent" boolean DEFAULT false NOT NULL,
	"company_name" text DEFAULT '',
	"instagram_handle" text DEFAULT '',
	"linkedin_url" text DEFAULT '',
	"youtube_channel" text DEFAULT '',
	"website_url" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);
