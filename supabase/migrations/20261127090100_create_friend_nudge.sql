-- Friend nudges (Squarer "Buffer magic" → "Notify <name>"):
-- activity_feed RLS only lets users insert their own rows, so nudging a
-- friend goes through this SECURITY DEFINER RPC. It verifies the caller is
-- genuinely a net creditor of the friend before inserting the ai_reminder
-- row, so the endpoint can't be abused to spam arbitrary users.
CREATE OR REPLACE FUNCTION public.create_friend_nudge(p_friend uuid, p_message text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_net numeric;
BEGIN
  IF p_friend IS NULL OR p_friend = auth.uid() THEN
    RETURN false;
  END IF;

  SELECT COALESCE(SUM(
    CASE WHEN e.paid_by = auth.uid() THEN them.share_amount ELSE -me.share_amount END
  ), 0)
    INTO v_net
  FROM public.expenses e
  JOIN public.expense_participants me
    ON me.expense_id = e.id AND me.user_id = auth.uid()
  JOIN public.expense_participants them
    ON them.expense_id = e.id AND them.user_id = p_friend
  WHERE COALESCE(me.is_settled, false) = false
    AND COALESCE(them.is_settled, false) = false
    AND (e.paid_by = auth.uid() OR e.paid_by = p_friend);

  IF v_net <= 0 THEN
    RETURN false;
  END IF;

  INSERT INTO public.activity_feed (user_id, type, metadata)
  VALUES (p_friend, 'ai_reminder', jsonb_build_object('message', left(p_message, 200)));
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.create_friend_nudge(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_friend_nudge(uuid, text) TO authenticated;
