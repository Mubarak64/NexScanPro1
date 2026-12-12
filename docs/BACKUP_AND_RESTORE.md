# Database Backup, Sync & Recovery Guide — NexScan Pro

Business records are stored persistently across **Cloud Firestore** and **PostgreSQL** (`src/db/schema.ts`, 27 relational tables). Important business state never depends solely on browser `localStorage`, and redeployment never wipes production tables.

---

## 1. Automated & Non-Destructive Sync

- **Real-time Upsert Mirroring**: Customer sign-ins, membership activations, service orders, projects, support tickets, refunds, wallet transactions, and admin updates automatically mirror non-destructively (`INSERT ... ON CONFLICT DO UPDATE`) to PostgreSQL via `/api/db/sync-record`.
- **Full Sync Button (Admin Mobile / Web)**: Open **Admin Workspace -> Backups & Deploy -> Sync Firestore to PostgreSQL**. This safely mirrors all 22 Firestore collections into PostgreSQL using upserts. Existing PostgreSQL rows not present in Firestore are never deleted.
- **Automated 24-Hour Snapshots**: Whenever a full sync runs and the latest stored snapshot in `database_backups` is older than 24 hours, the server automatically creates a SHA-256 checksummed JSON snapshot (`trigger_type: 'automated'`).

---

## 2. Manual Backup Snapshot (Mobile-Friendly)

1. Sign in as Super Admin or Admin on mobile or desktop.
2. Navigate to **Admin Workspace -> Backups & Deploy**.
3. Click **Create Snapshot Now**.
   - The server queries all business tables in PostgreSQL, computes a SHA-256 checksum over the canonical dataset, and stores a timestamped record in `database_backups`.
4. Under **Saved PostgreSQL Backup Snapshots**, tap **JSON** next to any snapshot to download `nexscan-backup-<id>.json` directly to your device or cloud drive.

---

## 3. Non-Destructive Restore (Admin UI)

Restoring a backup through the Admin UI performs a **transactional merge upsert** (`POST /api/admin/db/restore` with `confirmMerge: true`):
1. Open **Admin Workspace -> Backups & Deploy -> Non-Destructive Restore (Merge)**.
2. Select your downloaded `nexscan-backup-*.json` file.
3. The server validates the `checksumSha256` integrity hash against `snapshot.data`. Corrupted or tampered files are rejected before any database writes occur.
4. Valid records are upserted cleanly into PostgreSQL without dropping tables or deleting existing records, and a `POSTGRES_BACKUP_RESTORE` entry is written to `audit_logs`.

---

## 4. CLI PostgreSQL Backup & Restore (`pg_dump` / `pg_restore`)

For scheduled off-site infrastructure backups on external PostgreSQL (Neon / Supabase / RDS / Cloud SQL):

### Create compressed SQL dump
```bash
pg_dump -h "$SQL_HOST" -p "${SQL_PORT:-5432}" -U "$SQL_USER" -d "$SQL_DB_NAME" -F c -f "nexscan-backup-$(date +%F).dump"
```

### Restore schema + missing rows cleanly
```bash
# 1. Apply Drizzle migrations first on a fresh database
npm run db:migrate

# 2. Restore data from custom dump (or restore selectively per table)
pg_restore --no-owner --no-acl -h "$SQL_HOST" -p "${SQL_PORT:-5432}" -U "$SQL_USER" -d "$SQL_DB_NAME" "nexscan-backup-YYYY-MM-DD.dump"
```

### Verify Drizzle Migrations After Any Schema Change
```bash
npm run db:generate
npm run db:migrate
```
Never delete production tables or run destructive `DROP TABLE` scripts during redeployment.
