-- Phase 0285: qualified (eIDAS) timestamps per schedule and per site. NULL
-- follows the account setting (tenants.eidas_qualified), 1 always requests
-- one, 0 never. check_request_qualified is the choice for the next check only,
-- set by POST /v1/sites/{host}/check {"qualifiedTimestamp": true}, like
-- check_request_max.
ALTER TABLE schedules ADD COLUMN qualified_timestamp INTEGER CHECK (qualified_timestamp IN (0, 1));
ALTER TABLE sites ADD COLUMN qualified_timestamp INTEGER CHECK (qualified_timestamp IN (0, 1));
ALTER TABLE sites ADD COLUMN check_request_qualified INTEGER CHECK (check_request_qualified IN (0, 1));
