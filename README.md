# Stillnotes

A Chrome extension for taking notes from YouTube, with its website and an optional backend.

- `extension/`: the extension. Load it at `chrome://extensions` with Developer mode, Load unpacked.
- `site/`: website source. `node build.js` writes the finished site and the extension ZIP to `public/`.
- `server/`: accounts, export limits, cloud library, share links and Razorpay billing. Node 22.13 or later, no packages.
- `tools/`: `node tools/scenes.js` redraws the lecture pictures in `site/img`.
- `test/`: `node test/run.js` runs the tests. `node test/harness.js` runs the extension against a simulated lecture at `http://localhost:8790/watch?v=test123`.

## Website

Pushing to `main` deploys to GitHub Pages (Settings, Pages, Source: GitHub Actions).

## Turning on accounts and Pro

Without a backend everything works locally, with no accounts or limits. To turn the paid side on:

1. Deploy the `Dockerfile` to any host that offers a persistent disk, mounted at `/data`. Set the variables in `server/.env.example`.
2. In Razorpay, create a monthly and a yearly plan. Add a webhook to `https://YOUR-SERVER/api/billing/webhook` for `subscription.charged`, `subscription.cancelled`, `subscription.completed` and `subscription.halted`.
3. Put the server and website addresses in `extension/config.js`, then push.

The prices shown on the website are in `site/pages/index.html` and must match the Razorpay plans.

Not included yet: password reset and email verification, which need an email service.
