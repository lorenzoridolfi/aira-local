-- CreateTable
CREATE TABLE "internal_audits" (
    "id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "detail" TEXT,
    "severity" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "internal_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "internal_audits_created_at_idx" ON "internal_audits"("created_at");
