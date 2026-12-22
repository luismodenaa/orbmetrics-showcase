-- Protege writes de instancias antigas durante a janela entre o preflight e o
-- indice concorrente. O advisory lock serializa apenas e-mails que normalizam
-- para a mesma identidade.
CREATE FUNCTION "guard_user_case_insensitive_email"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  normalized_email text;
BEGIN
  normalized_email := lower(btrim(NEW."email"));
  PERFORM pg_advisory_xact_lock(hashtextextended(normalized_email, 0));

  IF EXISTS (
    SELECT 1
    FROM "User"
    WHERE "id" <> NEW."id"
      AND lower(btrim("email")) = normalized_email
  ) THEN
    RAISE EXCEPTION 'User.email conflicts after case-insensitive normalization'
      USING ERRCODE = '23505',
            CONSTRAINT = 'User_email_normalized_guard_key';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "User_case_insensitive_email_guard"
BEFORE INSERT OR UPDATE OF "email" ON "User"
FOR EACH ROW
EXECUTE FUNCTION "guard_user_case_insensitive_email"();

-- Falha antes da criacao do indice concorrente caso a base legada possua
-- identidades que colidam depois de lower(btrim(email)). A reconciliacao e
-- deliberadamente operacional: uma migration de auth nao pode escolher qual
-- conta de producao deve sobreviver nem mesclar dados automaticamente.
DO $$
BEGIN
  IF EXISTS (
    SELECT lower(btrim("email"))
    FROM "User"
    GROUP BY lower(btrim("email"))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot install case-insensitive User.email guard: normalized duplicates exist';
  END IF;
END $$;
