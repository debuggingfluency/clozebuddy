# ClozeBuddy — Standalone

A cloze-deletion practice app that's just HTML, CSS, and JS — no build step,
no server, no dependencies. Open `index.html` directly or host it anywhere,
including GitHub Pages.

## Deploying to GitHub Pages

Push this folder to a repo, then point GitHub Pages at it (Settings → Pages).
Depending on your setup that might mean serving from `standalone-cloze/`
directly, copying its contents to the repo root or `docs/`, or a `gh-pages`
branch. Once it's published, everything runs client-side — there's nothing
else to configure.

## How it works

Decks and cards live in the browser's `localStorage`, nothing more. There's
no account, no sync, no server — clear your site data and your decks are
gone, and nothing you do here ever leaves the browser.

There's also no LLM API wired in anywhere, on purpose — no keys to manage,
nothing to pay for. When you create a deck or add more cards, the app builds
a prompt for you to paste into whatever LLM you already use (ChatGPT,
Claude, Gemini, whatever), and you paste its JSON response back in. The
"New deck" and per-deck "Add" flows walk you through that as a short wizard;
you can also just import or hand-type cards if you'd rather skip the LLM
entirely.

Practice works like a normal spaced-repetition app: each card has a mastery
score and a due date, and due cards come up first. Mastery only updates once
you finish a whole session — bail out early and that session's grading is
discarded, so partial runs can't quietly inflate your progress. (Marking a
card "Known" is the one exception, since that's a deliberate call, not a
graded answer.)

The rest is standard stuff: search and a language filter on the deck list,
a light/dark/system theme in Settings, and export/import for the whole
collection as a single JSON backup.

## Relationship to the browser extension's Cloze feature

This is a cut-down port of `features/clozebuddy/clozebuddy.js` from the main
extension — same deck/mastery/practice model, similar look, but without
anything that depended on the extension's backend: no Known/Tracking
vocabulary gating, no grammar-coverage planning, no bundled Russian verb
dataset, no Speaking/Whisper transcription. Listening mode still works,
just via the browser's built-in `speechSynthesis` instead.
