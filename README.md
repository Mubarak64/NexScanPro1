# NexScan Pro — Mubarak Digital Club

Production SaaS digital services marketplace, membership & credit wallet platform built with React, TypeScript, Tailwind CSS, Express / Netlify Functions, Firebase Auth + Firestore, and permanent PostgreSQL persistence via Drizzle ORM.

## Architecture Overview

- **Frontend**: Mobile-first React + TypeScript + Tailwind CSS (`src/App.tsx`, `src/components/PublicWebsite.tsx`, `src/components/CustomerPortal.tsx`, `src/components/AdminDashboard.tsx`).
- **Backend API**: Express application (`src/server/app.ts`) running in Node (`server.ts`) and bundled seamlessly for Netlify Functions (`netlify/functions/api.ts`).
- **Permanent Database**: PostgreSQL (`src/db/schema.ts` with 27 relational tables, Drizzle SQL migrations in `drizzle/`, non-destructive sync, automated 24h snapshots, and merge restore in `src/db/repository.ts`) paired with Firebase Auth & Cloud Firestore (`firebase-applet-config.json`, `firestore.rules`).
- **Integrations**:
  - **Razorpay (TEST MODE enforced)**: Server-side order creation, HMAC-SHA256 payment verification, duplicate payment protection, and raw-body webhook signature verification.
  - **WhatsApp Business Cloud API**: Opt-in gated Meta Graph API v21.0 messaging & template notifications.
  - **Email (Resend)**: Welcome messages, membership receipts, order updates, and project status emails.

## NPM Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts Node + Express + Vite dev server on port 3000 |
| `npm run build` | Builds production frontend SPA to `dist/` |
| `npm run lint` | Runs TypeScript strict check (`tsc --noEmit`) |
| `npm run db:generate` | Generates SQL migrations from `src/db/schema.ts` into `drizzle/` |
| `npm run db:migrate` | Applies Drizzle SQL migrations to your configured PostgreSQL database |
| `npm run export:zip` | Exports a secret-free production ZIP archive to `exports/nexscan-pro-production.zip` |

## Quick Setup & Export

1. Copy `.env.example` to `.env` (for local development) or add the variables in Netlify Site Settings -> Environment Variables. Never commit `.env` or secret files.
2. Provision or connect PostgreSQL and run `npm run db:migrate`.
3. To download a clean deployment ZIP from your phone or computer at any time, open **Admin Workspace -> Backups & Deploy -> Download Production ZIP** (or run `npm run export:zip`).

See:
- `docs/DEPLOYMENT_NETLIFY.md` — Netlify deployment, Netlify Functions, custom domain, DNS & Firebase domain setup
- `docs/BACKUP_AND_RESTORE.md` — PostgreSQL backup, restore & Firestore sync procedures
- `docs/SECURITY.md` — Implemented security controls, audit findings, and remaining operational risks
