-- Phase 0324: the case that the captures of a schedule or a crawl go into. NULL:
-- none, and a case that is deleted leaves NULL behind. A run of a schedule has the
-- case the schedule had when the run started. Additive: the code before this
-- migration runs with it.
ALTER TABLE schedules ADD COLUMN case_id TEXT REFERENCES cases(id) ON DELETE SET NULL;
ALTER TABLE crawls    ADD COLUMN case_id TEXT REFERENCES cases(id) ON DELETE SET NULL;
CREATE INDEX idx_schedules_case ON schedules (case_id) WHERE case_id IS NOT NULL;
CREATE INDEX idx_crawls_case    ON crawls (case_id) WHERE case_id IS NOT NULL;
