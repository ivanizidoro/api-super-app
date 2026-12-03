CREATE TABLE "client_erp_contracts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "contract_id" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_erp_contracts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "client_erp_contracts_tenant_id_client_id_contract_id_key"
ON "client_erp_contracts"("tenant_id", "client_id", "contract_id");

CREATE INDEX "client_erp_contracts_tenant_id_client_id_idx"
ON "client_erp_contracts"("tenant_id", "client_id");

ALTER TABLE "client_erp_contracts"
ADD CONSTRAINT "client_erp_contracts_tenant_id_client_id_fkey"
FOREIGN KEY ("tenant_id", "client_id") REFERENCES "users"("tenant_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE;
