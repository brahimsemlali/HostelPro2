-- 040 — Property locale: every property gets its own country, currency and
-- time zone, so the app works for hostels anywhere (not only Morocco).
--
-- * properties.timezone (IANA, default 'Africa/Casablanca') and
--   properties.country (ISO alpha-2, default 'MA'). `currency` already exists
--   (001, default 'MAD'). Existing rows keep Morocco/MAD: nothing changes for
--   current customers.
-- * property_today(property) = the property's calendar date. The database
--   runs in UTC, so CURRENT_DATE is the wrong day for part of every day
--   anywhere east or west of UTC.
-- * issue_invoice / issue_credit_note (034) date invoices in the property's
--   zone instead of Casablanca. Bodies are otherwise copied unchanged from 034.
-- * current_occupancy (017) and the housekeeping guest scope (031) use
--   property_today() instead of CURRENT_DATE.
--
-- Depends on: 017, 031, 034. Safe to re-run.
-- Pre-flight: none. The app tolerates this migration being absent (it falls
-- back to MAD / Africa/Casablanca) and starts using the columns once applied.

-- ── 1. Columns ──────────────────────────────────────────────────────────────
ALTER TABLE properties ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Africa/Casablanca';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS country  TEXT NOT NULL DEFAULT 'MA';

UPDATE properties SET currency = 'MAD' WHERE currency IS NULL OR btrim(currency) = '';
UPDATE properties SET currency = upper(btrim(currency)) WHERE currency <> upper(btrim(currency));
ALTER TABLE properties ALTER COLUMN currency SET DEFAULT 'MAD';
ALTER TABLE properties ALTER COLUMN currency SET NOT NULL;

ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_currency_iso;
ALTER TABLE properties ADD CONSTRAINT properties_currency_iso CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_country_iso;
ALTER TABLE properties ADD CONSTRAINT properties_country_iso CHECK (country ~ '^[A-Z]{2}$');

-- A CHECK cannot look up pg_timezone_names, so a trigger validates the zone:
-- AT TIME ZONE raises on an unknown name.
CREATE OR REPLACE FUNCTION trg_properties_valid_timezone()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM NOW() AT TIME ZONE NEW.timezone;
  RETURN NEW;
EXCEPTION WHEN invalid_parameter_value THEN
  RAISE EXCEPTION 'invalid_timezone: %', NEW.timezone USING ERRCODE = '22023';
END;
$$;

DROP TRIGGER IF EXISTS properties_valid_timezone ON properties;
CREATE TRIGGER properties_valid_timezone
  BEFORE INSERT OR UPDATE OF timezone ON properties
  FOR EACH ROW EXECUTE FUNCTION trg_properties_valid_timezone();

-- ── 2. property_today() ─────────────────────────────────────────────────────
-- SECURITY DEFINER so RLS policies can call it without recursing into the
-- properties policies; it reveals only a date.
CREATE OR REPLACE FUNCTION property_today(p_property UUID)
RETURNS DATE
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (NOW() AT TIME ZONE COALESCE(
    (SELECT timezone FROM properties WHERE id = p_property),
    'Africa/Casablanca'
  ))::DATE;
$$;
REVOKE ALL ON FUNCTION property_today(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION property_today(UUID) TO authenticated, service_role;

-- ── 3. Invoices dated in the property's zone (bodies from 034) ──────────────
CREATE OR REPLACE FUNCTION issue_invoice(
  p_booking_id UUID,
  p_lines      JSONB,
  p_totals     JSONB,
  p_company    JSONB DEFAULT NULL
)
RETURNS invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b          bookings%ROWTYPE;
  p          properties%ROWTYPE;
  l          property_legal%ROWTYPE;
  g          guests%ROWTYPE;
  v_rank     INT;
  v_expected NUMERIC;
  v_tax      NUMERIC := 0;
  v_ttc      NUMERIC := (p_totals->>'total_ttc')::NUMERIC;
  v_ht       NUMERIC := (p_totals->>'total_ht')::NUMERIC;
  v_tva      NUMERIC := (p_totals->>'total_tva')::NUMERIC;
  v_ttax     NUMERIC := COALESCE((p_totals->>'tourist_tax')::NUMERIC, 0);
  v_lines_ttc NUMERIC;
  v_lines_tva NUMERIC;
  v_date     DATE := property_today((SELECT property_id FROM bookings WHERE id = p_booking_id));
  v_year     INT;
  v_seq      INT;
  v_bed      TEXT;
  v_paid     NUMERIC;
  v_methods  TEXT[];
  v_issuer   TEXT;
  v_company_ice TEXT := NULLIF(btrim(COALESCE(p_company->>'company_ice', '')), '');
  result     invoices%ROWTYPE;
BEGIN
  -- Lock the booking: two clicks / two receptionists serialise here.
  SELECT * INTO b FROM bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking_not_found'; END IF;

  v_rank := invoice_caller_rank(b.property_id);
  IF v_rank < 2 THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT * INTO p FROM properties WHERE id = b.property_id;
  SELECT * INTO l FROM property_legal WHERE property_id = b.property_id;
  IF NOT FOUND OR COALESCE(btrim(l.legal_name), '') = '' OR l.ice IS NULL OR COALESCE(btrim(l.if_number), '') = '' THEN
    RAISE EXCEPTION 'legal_info_missing';
  END IF;

  IF EXISTS (SELECT 1 FROM invoices WHERE booking_id = b.id AND kind = 'invoice' AND cancelled_at IS NULL) THEN
    RAISE EXCEPTION 'invoice_exists';
  END IF;

  IF v_company_ice IS NOT NULL AND v_company_ice !~ '^[0-9]{15}$' THEN
    RAISE EXCEPTION 'invalid_ice';
  END IF;

  -- Totals must match what the booking says is owed (stay + extras), to the centime.
  SELECT b.total_price + COALESCE(SUM(quantity * unit_price), 0) INTO v_expected
  FROM booking_extras WHERE booking_id = b.id;

  IF l.tourist_tax_mode = 'included' AND l.tourist_tax_per_night > 0 THEN
    v_tax := LEAST(ROUND(l.tourist_tax_per_night * GREATEST(b.nights, 0) * GREATEST(COALESCE(b.adults, 1), 1), 2), b.total_price);
  END IF;

  SELECT COALESCE(SUM((x->>'total_ttc')::NUMERIC), 0), COALESCE(SUM((x->>'total_tva')::NUMERIC), 0)
    INTO v_lines_ttc, v_lines_tva
  FROM jsonb_array_elements(p_lines) x;

  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0
     OR v_ttc IS NULL OR v_ht IS NULL OR v_tva IS NULL
     OR ABS(v_ttc - v_expected) > 0.01
     OR ABS(v_lines_ttc - v_ttc) > 0.01
     OR ABS(v_lines_tva - v_tva) > 0.01
     OR ABS(v_ht + v_tva + v_ttax - v_ttc) > 0.01
     OR ABS(v_ttax - v_tax) > 0.01
     OR (NOT l.vat_registered AND v_tva <> 0) THEN
    RAISE EXCEPTION 'total_mismatch';
  END IF;

  SELECT * INTO g FROM guests WHERE id = b.guest_id;

  SELECT NULLIF(concat_ws(' - ', r.name, bd.name), '') INTO v_bed
  FROM beds bd LEFT JOIN rooms r ON r.id = bd.room_id WHERE bd.id = b.bed_id;

  SELECT COALESCE(SUM(CASE WHEN type = 'refund' THEN -amount ELSE amount END), 0),
         COALESCE(array_agg(DISTINCT method) FILTER (WHERE type <> 'refund'), '{}')
    INTO v_paid, v_methods
  FROM payments WHERE booking_id = b.id AND status = 'completed';

  SELECT COALESCE((SELECT name FROM staff WHERE user_id = auth.uid() AND property_id = b.property_id LIMIT 1), 'Propriétaire')
    INTO v_issuer;

  v_year := EXTRACT(YEAR FROM v_date)::INT;
  v_seq  := next_invoice_seq(b.property_id, 'invoice', v_year);

  INSERT INTO invoices (
    property_id, booking_id, guest_id, kind, year, seq, number, issue_date,
    seller, buyer, stay, lines, vat_breakdown,
    total_ht, total_tva, tourist_tax, total_ttc, amount_paid, payment_methods,
    vat_registered, issued_by, issued_by_name
  ) VALUES (
    b.property_id, b.id, b.guest_id, 'invoice', v_year, v_seq,
    'F-' || v_year || '-' || lpad(v_seq::TEXT, 4, '0'), v_date,
    jsonb_build_object(
      'name', p.name, 'legal_name', l.legal_name, 'legal_form', l.legal_form,
      'address', COALESCE(NULLIF(btrim(l.legal_address), ''), p.address), 'city', p.city,
      'phone', p.phone, 'email', p.email, 'ice', l.ice, 'if_number', l.if_number, 'rc', l.rc,
      'patente', l.patente, 'cnss', l.cnss, 'bank_details', l.bank_details,
      'invoice_footer', l.invoice_footer, 'vat_registered', l.vat_registered
    ),
    jsonb_build_object(
      'name', COALESCE(NULLIF(btrim(concat_ws(' ', g.first_name, upper(g.last_name))), ''), 'Client'),
      'document', CASE WHEN g.document_number IS NOT NULL THEN
        CASE g.document_type WHEN 'passport' THEN 'Passeport' WHEN 'cin' THEN 'CIN' WHEN 'id_card' THEN 'Carte d''identité'
             ELSE COALESCE(g.document_type, 'Document') END || ' ' || g.document_number END,
      'nationality', g.nationality,
      'company_name', NULLIF(btrim(COALESCE(p_company->>'company_name', '')), ''),
      'company_ice', v_company_ice,
      'company_address', NULLIF(btrim(COALESCE(p_company->>'company_address', '')), '')
    ),
    jsonb_build_object(
      'check_in_date', b.check_in_date, 'check_out_date', b.check_out_date, 'nights', b.nights,
      'adults', COALESCE(b.adults, 1), 'bed', v_bed, 'source', b.source, 'external_ref', b.external_booking_id
    ),
    p_lines, COALESCE(p_totals->'vat_breakdown', '[]'::jsonb),
    v_ht, v_tva, v_ttax, v_ttc, v_paid, v_methods,
    l.vat_registered, auth.uid(), v_issuer
  ) RETURNING * INTO result;

  RETURN result;
END $$;

REVOKE ALL ON FUNCTION issue_invoice(UUID, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION issue_invoice(UUID, JSONB, JSONB, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION issue_credit_note(p_invoice_id UUID, p_reason TEXT)
RETURNS invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o       invoices%ROWTYPE;
  v_date  DATE := property_today((SELECT property_id FROM invoices WHERE id = p_invoice_id));
  v_year  INT;
  v_seq   INT;
  v_issuer TEXT;
  result  invoices%ROWTYPE;
BEGIN
  SELECT * INTO o FROM invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND OR o.kind <> 'invoice' THEN RAISE EXCEPTION 'invoice_not_found'; END IF;
  IF invoice_caller_rank(o.property_id) < 3 THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'already_cancelled'; END IF;
  IF COALESCE(btrim(p_reason), '') = '' THEN RAISE EXCEPTION 'reason_required'; END IF;

  SELECT COALESCE((SELECT name FROM staff WHERE user_id = auth.uid() AND property_id = o.property_id LIMIT 1), 'Propriétaire')
    INTO v_issuer;

  v_year := EXTRACT(YEAR FROM v_date)::INT;
  v_seq  := next_invoice_seq(o.property_id, 'credit_note', v_year);

  INSERT INTO invoices (
    property_id, booking_id, guest_id, kind, year, seq, number, issue_date, credited_invoice_id, credited_number, notes,
    seller, buyer, stay, lines, vat_breakdown,
    total_ht, total_tva, tourist_tax, total_ttc, amount_paid, payment_methods,
    vat_registered, issued_by, issued_by_name
  ) VALUES (
    o.property_id, o.booking_id, o.guest_id, 'credit_note', v_year, v_seq,
    'AV-' || v_year || '-' || lpad(v_seq::TEXT, 4, '0'), v_date, o.id, o.number, btrim(p_reason),
    o.seller, o.buyer, o.stay,
    (SELECT COALESCE(jsonb_agg(x || jsonb_build_object(
        'total_ht',  -((x->>'total_ht')::NUMERIC),
        'total_tva', -((x->>'total_tva')::NUMERIC),
        'total_ttc', -((x->>'total_ttc')::NUMERIC))), '[]'::jsonb)
     FROM jsonb_array_elements(o.lines) x),
    (SELECT COALESCE(jsonb_agg(x || jsonb_build_object(
        'base_ht', -((x->>'base_ht')::NUMERIC),
        'tva',     -((x->>'tva')::NUMERIC))), '[]'::jsonb)
     FROM jsonb_array_elements(o.vat_breakdown) x),
    -o.total_ht, -o.total_tva, -o.tourist_tax, -o.total_ttc, 0, '{}',
    o.vat_registered, auth.uid(), v_issuer
  ) RETURNING * INTO result;

  UPDATE invoices SET cancelled_at = NOW(), cancel_reason = btrim(p_reason) WHERE id = o.id;

  RETURN result;
END $$;

REVOKE ALL ON FUNCTION issue_credit_note(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION issue_credit_note(UUID, TEXT) TO authenticated;

-- ── 4. current_occupancy (017) with the property's "today" ──────────────────
CREATE OR REPLACE VIEW public.current_occupancy
WITH (security_invoker = true)
AS
SELECT
  b.id           AS bed_id,
  b.name         AS bed_name,
  b.status,
  r.id           AS room_id,
  r.name         AS room_name,
  r.type         AS room_type,
  bk.id          AS booking_id,
  bk.check_in_date,
  bk.check_out_date,
  g.id           AS guest_id,
  g.first_name || ' ' || g.last_name AS guest_name,
  g.nationality,
  g.phone,
  b.property_id
FROM beds b
LEFT JOIN rooms r  ON b.room_id = r.id
LEFT JOIN bookings bk ON bk.bed_id = b.id
  AND bk.status = 'checked_in'
  AND bk.check_out_date > property_today(b.property_id)
LEFT JOIN guests g ON bk.guest_id = g.id;

-- ── 5. Housekeeping guest scope (031) with the property's "today" ───────────
ALTER POLICY "staff_read_guests" ON guests
  USING (
    property_id = (SELECT get_my_property_id())
    AND (
      (SELECT get_my_role_rank()) >= 2
      OR EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.guest_id = guests.id
          AND b.property_id = guests.property_id
          AND b.status IN ('confirmed', 'checked_in', 'checked_out')
          -- Same property as the row (checked above); a scalar subquery keeps
          -- this evaluated once per query (InitPlan), like 023's policies.
          AND b.check_in_date <= (SELECT property_today((SELECT get_my_property_id()))) + 1
          AND b.check_out_date >= (SELECT property_today((SELECT get_my_property_id()))) - 1
      )
    )
  );
