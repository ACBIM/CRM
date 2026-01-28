ALTER TABLE "EstimateLine" ADD COLUMN IF NOT EXISTS "superCategoryId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'EstimateLine_superCategoryId_fkey'
  ) THEN
    ALTER TABLE "EstimateLine"
      ADD CONSTRAINT "EstimateLine_superCategoryId_fkey"
      FOREIGN KEY ("superCategoryId") REFERENCES "CatalogCategory"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
