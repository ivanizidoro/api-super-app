ALTER TABLE "chat_conversations"
ADD COLUMN "satisfaction_rating" SMALLINT;

ALTER TABLE "chat_conversations"
ADD CONSTRAINT "chat_conversations_satisfaction_rating_check"
CHECK ("satisfaction_rating" IS NULL OR "satisfaction_rating" BETWEEN 1 AND 5);
