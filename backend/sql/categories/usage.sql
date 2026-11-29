-- How many of a person's records use a category.
SELECT
  (SELECT COUNT(*) FROM transactions WHERE user_id = $2 AND category_id = $1)::int AS transactions,
  (SELECT COUNT(*) FROM bills WHERE user_id = $2 AND category_id = $1)::int AS bills,
  (SELECT COUNT(*) FROM budgets WHERE user_id = $2 AND category_id = $1)::int AS budgets
