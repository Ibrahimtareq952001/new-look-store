-- Arabic search normalization. Must give the same result as normalizeArabic() in
-- packages/core/src/catalog.ts (a test checks the two against each other).
--   lowercase; drop tashkeel (U+064B–U+065F, U+0670) and tatweel (U+0640);
--   أ إ آ ٱ → ا, ة → ه, ى → ي, ؤ → و, ئ → ي; collapse spaces;
--   per word: drop a leading ال when the word is longer than 3 letters; جاكيت → جاكت.
CREATE OR REPLACE FUNCTION nl_normalize(s text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT regexp_replace(
           regexp_replace(
             btrim(regexp_replace(
               translate(
                 regexp_replace(lower(s), '[ً-ٰٟـ]', '', 'g'),
                 'أإآٱةىؤئ', 'ااااهيوي'),
               '\s+', ' ', 'g')),
             '(^| )ال(?=[^ ]{2})', '\1', 'g'),
           '(^| )جاكيت(?= |$)', '\1جاكت', 'g')
$$;
