# Foresight Scanner

A desktop horizon-scanning console for **Step 2 (Scanning) of the Houston Foresight Framework**. It runs STEEPLE-tagged searches across hundreds of source types and many languages, has an AI read the results and pull out signals of change, and keeps an inbox and signal library on your own computer.

It includes **Negative space** analysis: the drivers people *should* be talking about for a topic but aren't. The AI maps the drivers a serious conversation would be expected to cover, the app counts how often your scan actually mentions each one (by sphere: mainstream, expert, policy, market, fringe), targeted probes tell a true silence apart from a gap in your sources, and the AI suggests why each silence exists.

## Bring your own keys

Nobody shares anyone else's keys. On first launch the app opens **Settings**.

**The easy way: Sign in with OpenRouter.** Click the button, sign in to OpenRouter in your browser (a Google account works), and click Authorize. The app receives its own key automatically; there is nothing to copy or paste. OpenRouter gives access to GPT, Gemini, Claude and many other models from one account. Scans are paid from the credit you add at openrouter.ai/settings/credits; the key the app gets has a suggested $10 spending limit, which you can change before approving.

Or add keys yourself:

| What | Needed? | Where to get it |
|---|---|---|
| An AI provider: **OpenRouter** (sign-in button), or a key for **OpenAI** (ChatGPT), **Google Gemini**, **Anthropic** (Claude), or any **OpenAI-compatible** endpoint (Groq, a local Ollama or LM Studio) | Yes, to read results | openrouter.ai, platform.openai.com, aistudio.google.com, console.anthropic.com |
| **Brave Search API** key | Strongly recommended (web and news search) | brave.com/search/api |
| OpenAlex key, GitHub token | Optional (higher limits) | openalex.org, github.com/settings/tokens |

Chat subscriptions (ChatGPT Plus, the Gemini app, Microsoft Copilot, Claude Pro) don't include API access: API use is billed separately by each provider. Gemini and Brave have free tiers; check their current limits. Microsoft Copilot has no API for this, so Copilot users can pick any of the other providers.

Keys are encrypted with the operating system's key store (Windows DPAPI or the macOS Keychain) and are sent only to the service they belong to. The console page itself is blocked from making any network request; everything goes through the app.

## Install

Download the installer for your system from the **Releases** page:

- **Windows:** `Foresight-Scanner-Setup-x.y.z.exe`. The build is unsigned, so SmartScreen may say "Windows protected your PC": choose **More info → Run anyway**.
- **macOS:** the `.dmg`: the one ending in `-arm64` for Apple-silicon Macs (M1 and later), the other for older Intel Macs. The build is unsigned, so the first time, right-click the app and choose **Open**, or allow it under System Settings → Privacy & Security. Automatic updates on macOS need a signed build, so Mac users download new versions by hand.

## Updates

- **Console updates** (new sources, features, fixes to the scanning page) come straight from this repository's `app/console.html` the next time the app starts, with no reinstall. Turn this off in Settings if you prefer.
- **App updates** (Windows) install automatically from new GitHub releases.

## For the maintainer

One-time setup:

1. The repository must be **public**: installed apps download console updates and new versions from it without signing in.
2. `"consoleRepo"` in `package.json` names the repository installed apps check for console updates.
3. Push a tag such as `v1.0.0` (or create a release with that tag on GitHub). The **Build installers** workflow builds Windows and macOS installers and publishes the release.

Updating the scanning console:

```
npm run release-console -- path/to/signal-desk.html
```

This rebuilds `app/console.html`, bumps `app/page-version.json`, and keeps a copy in `page/`. Commit and push to `main`: everyone gets it on their next launch.

Releasing a new app version: bump `"version"` in `package.json`, commit, and push a matching tag (`v1.0.1`).

Local development:

```
npm install
npm start          # run the app
npm run check      # offline checks
```

Test runs that shouldn't touch your real data: set `FSD_SMOKE_DIR` to an empty folder and run `npm start`. The app loads the console, exercises the bridge, prints a report and quits.

## How it fits together

- `app/console.html`: the scanning console (the same page that runs as a Claude artifact), wrapped by `scripts/sync-page.js`.
- `app/shim.js`: gives the console the `window.claude` interface it expects. Storage goes to a local JSON file, AI calls go to your chosen provider, searches go to the engines below, and exports open a save dialog.
- `lib/engines.js`: search engines (Brave web and news, GDELT, OpenAlex, arXiv, Federal Register, Hacker News, GitHub), normalised to one result shape.
- `lib/llm.js`: one completion call over OpenRouter, OpenAI, Gemini, Anthropic and OpenAI-compatible APIs.
- `lib/openrouter-auth.js`: "Sign in with OpenRouter" (OAuth PKCE with a one-time listener on localhost that receives the new key).
- `main.js` / `preload.js`: the Electron app, encrypted settings, and a narrow bridge with a fixed list of channels.
