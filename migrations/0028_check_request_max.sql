-- Sites PR 17: a cap of captures for the next check only, set by POST /v1/sites/{host}/check {"maxCaptures": n}.
ALTER TABLE sites ADD COLUMN check_request_max INTEGER;
