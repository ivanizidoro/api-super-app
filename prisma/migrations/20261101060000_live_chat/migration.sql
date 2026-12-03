CREATE UNIQUE INDEX "users_tenant_id_id_key" ON "users"("tenant_id", "id");

CREATE TABLE "chat_conversations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "chat_conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "chat_conversations_tenant_id_client_id_key"
ON "chat_conversations"("tenant_id", "client_id");

CREATE UNIQUE INDEX "chat_conversations_tenant_id_id_key"
ON "chat_conversations"("tenant_id", "id");

CREATE INDEX "chat_conversations_tenant_id_status_updated_at_idx"
ON "chat_conversations"("tenant_id", "status", "updated_at");

CREATE INDEX "chat_messages_tenant_id_conversation_id_created_at_idx"
ON "chat_messages"("tenant_id", "conversation_id", "created_at");

ALTER TABLE "chat_conversations"
ADD CONSTRAINT "chat_conversations_tenant_id_fkey"
FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "chat_conversations"
ADD CONSTRAINT "chat_conversations_tenant_id_client_id_fkey"
FOREIGN KEY ("tenant_id", "client_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "chat_messages"
ADD CONSTRAINT "chat_messages_tenant_id_conversation_id_fkey"
FOREIGN KEY ("tenant_id", "conversation_id") REFERENCES "chat_conversations"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "chat_messages"
ADD CONSTRAINT "chat_messages_tenant_id_sender_id_fkey"
FOREIGN KEY ("tenant_id", "sender_id") REFERENCES "users"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
