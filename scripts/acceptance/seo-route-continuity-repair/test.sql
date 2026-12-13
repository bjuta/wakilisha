\set ON_ERROR_STOP on
-- Disposable Docker only. All authentication claims here refer to synthetic test actors.
BEGIN;
SET LOCAL SESSION AUTHORIZATION authenticator;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','d1377000-0000-4000-8000-000000000002',true),set_config('request.jwt.claims','{"sub":"d1377000-0000-4000-8000-000000000002","role":"authenticated"}',true);
DO $test$ BEGIN
BEGIN PERFORM public.admin_reconcile_seo_route_continuity_v1('APPROVE ISSUE 1377 SIX TRACKS'); RAISE EXCEPTION 'unauthorized mutation accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
SELECT 'UNAUTHORIZED=PASS';
BEGIN;
SET LOCAL SESSION AUTHORIZATION authenticator;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','d1377000-0000-4000-8000-000000000001',true),set_config('request.jwt.claims','{"sub":"d1377000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $test$ BEGIN
BEGIN PERFORM public.admin_reconcile_seo_route_continuity_v1('wrong approval'); RAISE EXCEPTION 'missing approval accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $test$;
ROLLBACK;
SELECT 'EXPLICIT_APPROVAL=PASS';
BEGIN;
SET LOCAL SESSION AUTHORIZATION postgres;
UPDATE public.registry_track_artists SET credit_order=5 WHERE id='a4555e2d-ed3f-480c-afb1-cbf4acb1c65c';
SET LOCAL SESSION AUTHORIZATION authenticator;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','d1377000-0000-4000-8000-000000000001',true),set_config('request.jwt.claims','{"sub":"d1377000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $test$ BEGIN
BEGIN PERFORM public.admin_reconcile_seo_route_continuity_v1('APPROVE ISSUE 1377 SIX TRACKS'); RAISE EXCEPTION 'stale mutation accepted'; EXCEPTION WHEN serialization_failure THEN IF SQLERRM NOT LIKE 'Track credit preimage drift:%' THEN RAISE; END IF; END;
END $test$;
ROLLBACK;
SELECT 'STALE_PREIMAGE=PASS';
-- Force failure on last Track's credit mutation, after Artist creation and prior credits.
BEGIN;
SET LOCAL SESSION AUTHORIZATION postgres;
CREATE FUNCTION public.wk_disposable_route_repair_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.track_id='cfdd9175-1869-4767-af83-c5c55454119d'::uuid THEN RAISE EXCEPTION 'WK_DISPOSABLE_FORCED_FAILURE'; END IF; RETURN NEW; END $$;
CREATE TRIGGER wk_disposable_route_repair_failure BEFORE UPDATE ON public.registry_track_artists FOR EACH ROW EXECUTE FUNCTION public.wk_disposable_route_repair_failure();
SET LOCAL SESSION AUTHORIZATION authenticator;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','d1377000-0000-4000-8000-000000000001',true),set_config('request.jwt.claims','{"sub":"d1377000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $test$ BEGIN
BEGIN PERFORM public.admin_reconcile_seo_route_continuity_v1('APPROVE ISSUE 1377 SIX TRACKS'); RAISE EXCEPTION 'forced failure did not occur'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'WK_DISPOSABLE_FORCED_FAILURE' THEN RAISE; END IF; END;
END $test$;
RESET ROLE;
RESET SESSION AUTHORIZATION;
SET LOCAL SESSION AUTHORIZATION postgres;
DO $test$ DECLARE c jsonb; BEGIN
IF EXISTS(SELECT 1 FROM public.registry_artists WHERE slug IN ('binti','dr-chimano','scooby-lincos')) OR EXISTS(SELECT 1 FROM platform_private.registry_mutation_operations WHERE actor_key='registry_seo_route_repair_admin') OR EXISTS(SELECT 1 FROM platform_private.registry_execution_grants WHERE actor_key='registry_seo_route_repair_admin') OR EXISTS(SELECT 1 FROM platform_private.registry_seo_route_repair_receipt_v1) THEN RAISE EXCEPTION 'rollback leaked state'; END IF;
FOR c IN SELECT value FROM jsonb_array_elements(platform_private.registry_seo_route_repair_spec_v1()) LOOP
IF platform_private.registry_discography_set_fingerprint_v1(platform_private.registry_track_artist_credit_set_v1((c->>'id')::uuid)) IS DISTINCT FROM c->>'credit_pin' THEN RAISE EXCEPTION 'rollback changed credits'; END IF;
END LOOP;
END $test$;
ROLLBACK;
SELECT 'ATOMIC_ROLLBACK=PASS';
BEGIN;
SET LOCAL SESSION AUTHORIZATION authenticator;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','d1377000-0000-4000-8000-000000000001',true),set_config('request.jwt.claims','{"sub":"d1377000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $test$ DECLARE r jsonb; BEGIN
r:=public.admin_reconcile_seo_route_continuity_v1('APPROVE ISSUE 1377 SIX TRACKS');
IF r->>'status'<>'verified' OR r->>'idempotent_replay'<>'false' OR jsonb_array_length(r->'routes')<>6 OR jsonb_array_length(r->'artists')<>3 OR jsonb_array_length(r->'operations')<>6 THEN RAISE EXCEPTION 'unexpected first receipt'; END IF;
END $test$;
COMMIT;
SELECT 'ATOMIC_COMMIT=PASS';
BEGIN;
SET LOCAL SESSION AUTHORIZATION authenticator;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','d1377000-0000-4000-8000-000000000001',true),set_config('request.jwt.claims','{"sub":"d1377000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $test$ DECLARE r jsonb; BEGIN
r:=public.admin_reconcile_seo_route_continuity_v1('APPROVE ISSUE 1377 SIX TRACKS');
IF r->>'idempotent_replay'<>'true' OR jsonb_array_length(r->'routes')<>6 THEN RAISE EXCEPTION 'invalid replay'; END IF;
END $test$;
COMMIT;
SELECT 'IDEMPOTENT_REPLAY=PASS';
BEGIN;
SET LOCAL SESSION AUTHORIZATION postgres;
DO $test$ BEGIN
IF (SELECT count(*) FROM platform_private.registry_mutation_operations WHERE actor_key='registry_seo_route_repair_admin')<>9 OR (SELECT count(*) FROM platform_private.registry_mutation_operations WHERE actor_key='registry_seo_route_repair_admin' AND status='succeeded' AND verifier_status='passed')<>9 THEN RAISE EXCEPTION 'operation ledger mismatch'; END IF;
IF (SELECT count(*) FROM platform_private.registry_execution_grants WHERE actor_key='registry_seo_route_repair_admin' AND status='consumed')<>9 THEN RAISE EXCEPTION 'grant ledger mismatch'; END IF;
IF (SELECT count(*) FROM platform_private.registry_review_events e JOIN platform_private.registry_execution_grants g ON g.id=e.execution_grant_id WHERE g.actor_key='registry_seo_route_repair_admin' AND e.decision='approved')<>9 THEN RAISE EXCEPTION 'review ledger mismatch'; END IF;
END $test$;
COMMIT;
SELECT 'NINE_GOVERNED_OPERATIONS=PASS';
