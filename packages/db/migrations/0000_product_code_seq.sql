-- Product codes: NL-0001, NL-0002, … (4 digits, growing past 9999).
CREATE SEQUENCE IF NOT EXISTS product_code_seq START 1;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION next_product_code() RETURNS text
LANGUAGE sql VOLATILE AS $$
  SELECT 'NL-' || lpad(n::text, greatest(4, length(n::text)), '0') FROM nextval('product_code_seq') AS n
$$;
