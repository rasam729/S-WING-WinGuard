-- Phase 3 Schema Fixes & Bengaluru Hospital Safe-Zone Seeding
-- 1. Ensure notifications has user_id for targeted citizen alerts
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS user_id INTEGER;

-- 2. Ensure reports has updated_at, resolved_at, resolved_by for lifecycle tracking
ALTER TABLE reports ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS resolved_by INTEGER;

-- 3. Ensure infrastructure has notes column for station/hospital names & descriptions
ALTER TABLE infrastructure ADD COLUMN IF NOT EXISTS notes TEXT;

-- 4. Seed key Bengaluru Hospitals into infrastructure if not already present
INSERT INTO infrastructure (type, status, location, notes)
SELECT v.type, v.status, ST_GeogFromText('POINT(' || v.lng || ' ' || v.lat || ')'), v.notes
FROM (VALUES
  ('hospital', 'functional', 77.6491, 12.9585, 'Manipal Hospital, Old Airport Road (HAL)'),
  ('hospital', 'functional', 77.6197, 12.9345, 'St. John''s Medical College Hospital, Koramangala'),
  ('hospital', 'functional', 77.5983, 12.8959, 'Apollo Hospital, Bannerghatta Road'),
  ('hospital', 'functional', 77.5988, 12.8891, 'Fortis Hospital, Bannerghatta Road'),
  ('hospital', 'functional', 77.5738, 12.9636, 'Victoria Hospital, KR Market'),
  ('hospital', 'functional', 77.6036, 12.9822, 'Bowring & Lady Curzon Hospital, Shivajinagar'),
  ('hospital', 'functional', 77.5965, 12.9432, 'NIMHANS Emergency Trauma Care, Hosur Road'),
  ('hospital', 'functional', 77.5681, 13.0285, 'MS Ramaiah Memorial Hospital, Mathikere'),
  ('hospital', 'functional', 77.7289, 12.9875, 'Manipal Hospital, Whitefield'),
  ('hospital', 'functional', 77.5801, 12.9304, 'Jayadeva Institute of Cardiology, Jayanagar')
) AS v(type, status, lng, lat, notes)
WHERE NOT EXISTS (
  SELECT 1 FROM infrastructure i WHERE i.type = 'hospital' AND i.notes = v.notes
);
