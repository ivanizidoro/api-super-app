CREATE TABLE "app_configurations" (
    "tenant_id" UUID NOT NULL,
    "app_name" VARCHAR(160) NOT NULL DEFAULT '',
    "description" VARCHAR(500),
    "support_email" VARCHAR(320),
    "privacy_url" VARCHAR(2048),
    "terms_url" VARCHAR(2048),
    "minimum_version" VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    "latest_version" VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    "force_update" BOOLEAN NOT NULL DEFAULT false,
    "maintenance_mode" BOOLEAN NOT NULL DEFAULT false,
    "maintenance_message" VARCHAR(500),
    "home" JSONB NOT NULL DEFAULT '[]',
    "menu" JSONB NOT NULL DEFAULT '[]',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_configurations_pkey" PRIMARY KEY ("tenant_id")
);

CREATE TABLE "app_banners" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(500),
    "image_url" VARCHAR(2048) NOT NULL,
    "button_text" VARCHAR(80),
    "action_url" VARCHAR(2048),
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_banners_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "app_banners_tenant_id_enabled_sort_order_starts_at_ends_at_idx"
ON "app_banners"("tenant_id", "enabled", "sort_order", "starts_at", "ends_at");

ALTER TABLE "app_configurations"
ADD CONSTRAINT "app_configurations_tenant_id_fkey"
FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "app_banners"
ADD CONSTRAINT "app_banners_tenant_id_fkey"
FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
