-- Čo znamená jedna porcia (kód zo src/shared/servings.ts); NULL = bežná porcia.
ALTER TABLE recipes ADD COLUMN servings_unit TEXT;
