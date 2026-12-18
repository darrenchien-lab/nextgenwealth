-- Two more account types: brokerage accounts and crypto exchanges.
-- The type list lives in a CHECK rule, so the old rule is replaced with a longer one.
ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_type_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_type_check CHECK (type IN ('bank', 'e_wallet', 'cash', 'credit_card', 'broker', 'crypto_exchange'));
