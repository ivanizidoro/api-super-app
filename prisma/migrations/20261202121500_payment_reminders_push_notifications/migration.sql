CREATE TYPE "PushDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

CREATE TABLE "client_push_tokens" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "platform" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "client_push_tokens_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "push_deliveries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "status" "PushDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "destination" VARCHAR(20) NOT NULL DEFAULT 'notifications',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_until" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "last_error" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payment_reminders" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "contract_id" VARCHAR(100) NOT NULL,
    "invoice_id" VARCHAR(100) NOT NULL,
    "due_date" DATE NOT NULL,
    "notification_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_reminders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "client_push_tokens_token_key" ON "client_push_tokens"("token");
CREATE INDEX "client_push_tokens_tenant_id_user_id_idx" ON "client_push_tokens"("tenant_id", "user_id");

CREATE UNIQUE INDEX "push_deliveries_notification_id_user_id_key"
ON "push_deliveries"("notification_id", "user_id");
CREATE INDEX "push_deliveries_status_next_attempt_at_lease_until_idx"
ON "push_deliveries"("status", "next_attempt_at", "lease_until");

CREATE UNIQUE INDEX "payment_reminders_notification_id_key"
ON "payment_reminders"("notification_id");
CREATE UNIQUE INDEX "payment_reminders_tenant_id_client_id_contract_id_invoice_id_due_date_key"
ON "payment_reminders"("tenant_id", "client_id", "contract_id", "invoice_id", "due_date");
CREATE INDEX "payment_reminders_tenant_id_due_date_idx"
ON "payment_reminders"("tenant_id", "due_date");

ALTER TABLE "client_push_tokens"
ADD CONSTRAINT "client_push_tokens_tenant_id_user_id_fkey"
FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "push_deliveries"
ADD CONSTRAINT "push_deliveries_tenant_id_user_id_fkey"
FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "push_deliveries_notification_id_fkey"
FOREIGN KEY ("notification_id") REFERENCES "notifications"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payment_reminders"
ADD CONSTRAINT "payment_reminders_tenant_id_client_id_fkey"
FOREIGN KEY ("tenant_id", "client_id") REFERENCES "users"("tenant_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "payment_reminders_notification_id_fkey"
FOREIGN KEY ("notification_id") REFERENCES "notifications"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
