# My Site V5 local review fixtures

`entry.tsx` renders the production `MiniSiteContent` with explicitly fictional content. It has no Convex provider, sessions or production data. These fixtures are not imported by the production entry points. The paired gallery is a layout example, not a claim of cleaning results.

Photography fixtures (Unsplash image URLs; review use only):
- `home.jpg`: https://images.unsplash.com/photo-1600210492486-724fe5c67fb0
- `kitchen.jpg`: https://images.unsplash.com/photo-1556912172-45b7abe8b7e1
- `portrait.jpg`: https://images.unsplash.com/photo-1580489944761-15a19d654956

To reproduce screenshots from the repository root, set `SCRUB_QA_CHROME` to an installed Chromium executable and `SCRUB_QA_ARTIFACT_DIR` to an absolute output directory, then run `node scripts/verifyMySiteV5.mjs`. The script runs Vite and a separate headless Chromium profile, exercises 64 combinations (E–H, light/dark, 320/390/768/1440 px, populated/sparse), checks overflow and image loading, tests gallery dismissal, and captures 16 full-page images. The normal production build is unaffected.
