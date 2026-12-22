-- normalizedEmail e os dois indices unicos ja protegem todos os writers. O
-- trigger temporario do preflight pode ser retirado antes de remover o guard
-- funcional concorrente.
DROP TRIGGER IF EXISTS "User_case_insensitive_email_guard" ON "User";
DROP FUNCTION IF EXISTS "guard_user_case_insensitive_email"();
