-- One clock for a session: the one that opened it. A session opens with the app's clock (now + 30
-- days); it is now read with the same clock, so a test clock and the database's never disagree.
CREATE FUNCTION person_by_session(p_token_hash text, p_now timestamptz)
  RETURNS TABLE (id uuid, login text, name text, email text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT p.id, p.login, p.name, p.email
    FROM sessions s JOIN people p ON p.id = s.person_id
    WHERE s.token_hash = p_token_hash AND s.expires_at > p_now
  $$;
REVOKE ALL ON FUNCTION person_by_session(text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION person_by_session(text, timestamptz) TO pono_app;
