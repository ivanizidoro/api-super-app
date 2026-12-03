CREATE TABLE "maintenance_schedules" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'scheduled',
    "affected_areas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "affected_plans" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "affected_customers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "maintenance_schedules_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "maintenance_schedules_tenant_id_status_starts_at_ends_at_idx"
ON "maintenance_schedules"("tenant_id", "status", "starts_at", "ends_at");

ALTER TABLE "maintenance_schedules"
ADD CONSTRAINT "maintenance_schedules_tenant_id_fkey"
FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
