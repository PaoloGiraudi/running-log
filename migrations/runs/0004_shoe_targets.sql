-- Shoe mileage targets: settings.shoe_target_km is the account default and
-- shoes.target_km overrides it for one pair. NULL means "use the default".
ALTER TABLE settings ADD COLUMN shoe_target_km INTEGER NOT NULL DEFAULT 700;
ALTER TABLE shoes ADD COLUMN target_km INTEGER;
