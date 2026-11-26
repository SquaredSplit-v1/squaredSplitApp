-- Overdue debts where the caller is the creditor — powers the Squarer tab's
-- "Buffer magic" cards (Figma 3:45428). SECURITY DEFINER so the friend's
-- participant row (which RLS hides from the caller) is visible to the
-- computation.
CREATE OR REPLACE FUNCTION public.get_overdue_debts()
RETURNS TABLE (
  expense_id uuid,
  friend_id uuid,
  friend_name text,
  friend_avatar text,
  expense_title text,
  share_amount numeric,
  days_overdue int,
  due_date date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.id,
    f.id,
    COALESCE(NULLIF(trim(f.full_name), ''), 'SquaredSplit User'),
    f.avatar_url,
    e.description,
    my.share_amount,
    (CURRENT_DATE - COALESCE(e.due_date, (e.created_at + interval '7 days')::date))::int,
    e.due_date
  FROM public.expenses e
  JOIN public.expense_participants my
    ON my.expense_id = e.id AND my.user_id = auth.uid()
  JOIN public.expense_participants fp
    ON fp.expense_id = e.id AND fp.user_id <> auth.uid()
  JOIN public.profiles f
    ON f.id = fp.user_id
  WHERE e.paid_by = auth.uid()
    AND COALESCE(my.is_settled, false) = false
    AND COALESCE(fp.is_settled, false) = false
    AND (CURRENT_DATE - COALESCE(e.due_date, (e.created_at + interval '7 days')::date)) >= 1
    AND f.deactivated_at IS NULL
    AND NOT public.has_block_between(auth.uid(), f.id)
  ORDER BY e.created_at DESC
  LIMIT 20;
$$;

REVOKE ALL ON FUNCTION public.get_overdue_debts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_overdue_debts() TO authenticated;
