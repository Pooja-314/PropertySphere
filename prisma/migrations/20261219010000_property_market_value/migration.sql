-- Market value enables rental-yield and valuation analytics (owner-declared, optional).
ALTER TABLE "Property" ADD COLUMN "marketValue" DECIMAL(14,2);
ALTER TABLE "Property" ADD CONSTRAINT property_market_value_chk CHECK ("marketValue" IS NULL OR "marketValue" > 0);
