# Deutsch — Premium Language Studio (v2 prototype)

Separate, non-published prototype. The original GitHub Pages site is not modified.

## Current prototype
- Responsive React + TypeScript + Vite starter
- Dark graphite/navy/gold design system
- Home sections: introduction, teacher, learning directions, reviews, contact
- 16 legacy review entries imported from original HTML into `src/reviews.json`
- Review reading modal
- Legacy image assets copied into `public/legacy-img/`

## Run locally
1. Install Node.js LTS from https://nodejs.org/
2. Open this folder in a terminal.
3. Run `npm install`
4. Run `npm run dev`
5. Open the local URL printed by Vite.

## Build
`npm run build`

## Important
The contact CTA currently uses a mailto link only. Supabase, secure request persistence, admin auth, photo storage, moderation, and production form are not implemented yet. Do not deploy this prototype as the final website.
