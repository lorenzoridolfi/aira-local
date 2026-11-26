-- CreateTable
CREATE TABLE "email_scenarios" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "applicable_profiles" TEXT[],
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "is_custom" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "email_scenarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_messages" (
    "scenario_id" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body_html" TEXT NOT NULL,
    "cta_label" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_messages_pkey" PRIMARY KEY ("scenario_id","locale")
);

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_scenario_id_fkey" FOREIGN KEY ("scenario_id") REFERENCES "email_scenarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
