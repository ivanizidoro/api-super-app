ALTER TABLE "users"
ADD COLUMN "erp_customer_id" VARCHAR(100),
ADD COLUMN "erp_contract_id" VARCHAR(100);

DROP INDEX "users_email_key";

CREATE UNIQUE INDEX "users_tenant_id_email_key"
ON "users"("tenant_id", "email");

CREATE UNIQUE INDEX "users_global_email_key"
ON "users"("email")
WHERE "tenant_id" IS NULL;

CREATE UNIQUE INDEX "users_tenant_erp_customer_contract_key"
ON "users"("tenant_id", "erp_customer_id", "erp_contract_id");
