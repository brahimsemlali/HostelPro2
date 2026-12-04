-- 041 — Channel manager "today" per property. Requires 040 and 037–039.
-- Apply ONLY where 037 is applied (channel_enqueue exists). If 037–039 are not
-- in production yet, apply this file right after them.
--
-- 037 clamped every queued slice to Casablanca's "today". A property in
-- America/Lima would lose its own today for several hours each evening, and
-- one in Asia/Tokyo would push a day that has already ended. channel_enqueue
-- now clamps to property_today(p_property_id). channel_today() (passed by the
-- triggers and channel_enqueue_full as the slice start, before the clamp)
-- becomes the earliest calendar date on Earth (UTC-12), so it never cuts a
-- property's today; the per-property clamp below does the real work.
-- channel_enqueue's body is otherwise copied unchanged from 037.

CREATE OR REPLACE FUNCTION channel_today()
RETURNS DATE LANGUAGE sql STABLE AS $$
  SELECT (NOW() AT TIME ZONE 'Etc/GMT+12')::DATE;
$$;

CREATE OR REPLACE FUNCTION channel_enqueue(
  p_property_id UUID, p_room_type_id UUID, p_kind TEXT,
  p_from DATE, p_to DATE, p_reason TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := property_today(p_property_id);
  v_from  DATE := GREATEST(p_from, v_today);
  v_to    DATE := LEAST(p_to, v_today + channel_horizon_days());
BEGIN
  IF p_room_type_id IS NULL OR v_to <= v_from THEN
    RETURN;
  END IF;
  -- Paused connections keep queueing: the worker holds their slices and
  -- sends them on resume, so no change is lost and no full sync is needed.
  IF NOT EXISTS (
    SELECT 1 FROM channel_connections
    WHERE property_id = p_property_id AND status IN ('active', 'paused')
  ) THEN
    RETURN;
  END IF;
  INSERT INTO channel_ari_queue (property_id, room_type_id, kind, date_from, date_to, reason)
  VALUES (p_property_id, p_room_type_id, p_kind, v_from, v_to, p_reason);
END;
$$;

REVOKE ALL ON FUNCTION channel_enqueue(UUID, UUID, TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon, authenticated;
