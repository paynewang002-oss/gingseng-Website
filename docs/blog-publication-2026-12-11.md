# Five-language blog publication — 2026-12-11

Imported six English publication drafts and six corresponding Chinese editorial editions from `/Users/mac/WorkBuddy/ginseng/blog`. The original directory is unchanged. `content/blog/manifest.json` records filenames, original English SHA-256 hashes, and photo provenance. No internal video notes or SEO planning tables are rendered.

- English preserves the supplied long-form articles, tables, FAQs and links, with focused corrections to the Rg1/Rb1 comparison, sugar-yield arithmetic, blanket six-year requirements and unverified legal-limit wording.
- Simplified Chinese uses the supplied Chinese edition, which the source guide explicitly describes as a separate adaptation rather than a sentence-by-sentence English translation. Traditional Chinese is converted from that edition; Japanese and Korean localize the Chinese edition and include the same factual qualifications.
- All languages clarify that appearance is a clue rather than proof; historical market figures, example yields and brand-specific grading or inspection practices are not universal current guarantees. No author credentials have been invented. Attribution is to the site editorial team.
- The six covers are resized/cropped real photos from the existing library, with no generated roots. The processing article uses an illustrative root photograph, not an unverified claim that the photograph shows sugared red ginseng. Forest-cultivated material is not presented as proven wild material.

## Routes and maintenance

`/blog/` and its six article routes exist at `/`, `/ja/`, `/ko/`, `/zh-hans/`, `/zh-hant/`. Existing `/knowledge/` pages remain and list the six new guides. Home, main navigation, related links, canonical URLs, hreflang, social images and the sitemap include the blog.

Edit Markdown in `content/blog/<locale>/`, then `npm run build`. The build renders GitHub-style tables using the pinned `marked` dependency. Source metadata stays outside rendered articles. English FAQPage data is copied from visible Q&A; no invisible FAQ text is generated for other editions.

## Validation

`npm run build`, `npm test`, `git diff --check`. The blog test checks all 30 localized articles and five directories for links, image files, canonical/hreflang, balanced quotes, visible FAQ parity, publication dates, and internal-note leakage. Existing checkout tests remain in place.

Safety reference used for the educational disclaimer: https://www.nccih.nih.gov/health/asian-ginseng. Six-year premium specification reference: https://kgc-globalb2b.com/main/html.php?htmid=proc%2Fbrand.html. These references do not validate every quantitative statement in the supplied drafts.

## Same-day correction requested by the user

The initial new Blog index listed only the six new posts, omitting links to the three existing knowledge articles. Their bodies and original URLs were retained. The Blog index now lists all nine articles in every language. Original article URLs stay at `/knowledge/`; no duplicate article bodies or changed canonical URLs are introduced.

Replaced the covers for grading, root quality and sugar processing. The user archived the former `素材库/15年/` images and explicitly excluded them from future use. The three rejected derived covers have been removed from published assets; replacements use new `-v2.webp` URLs to avoid stale image caches. The manifest records the new, still-accessible sources.

## Topic-matched public photographs

At the user's further request, the grading cover now uses the official JungKwanJang Heaven 30ji 600g tin photograph, and the sugar-processing cover uses an actual red-ginseng-slice photograph from Bransontea. `manifest.json` records each public page and image URL. Originals and source notes are kept under the project image library. Per-language captions and alt text identify the subjects accurately; the sugar article expressly does not allege that the photographed product contains added sugar. The user stated that they will handle image copyright matters. Original articles remain in all five Blog directories.
