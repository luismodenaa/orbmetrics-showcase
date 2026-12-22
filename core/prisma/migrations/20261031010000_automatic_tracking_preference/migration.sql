-- Distinguish the site's automatic tracking policy from a visitor's explicit action.
ALTER TYPE "CookieConsentAction" ADD VALUE IF NOT EXISTS 'AUTO_DEFAULT';
