# Ansoff

A desktop app for **Step 2 (Scanning) of the Houston Foresight Framework**. Type in a topic, and it searches news, research, government, tech and many other kinds of sources, has an AI pick out signals of change, and keeps your inbox and signal library on your own computer. Its **Negative space** tab shows what people *should* be talking about for your topic but aren't.

It's named for Igor Ansoff, who in 1975 argued that the surprises that matter announce themselves first as "weak signals", the faint early clues that horizon scanning exists to catch. (Until version 1.1 the app was called Foresight Scanner.)

## Download

Click the one for your computer. The download starts right away.

| Your computer | Download |
|---|---|
| **Windows** | [**Download for Windows**](https://github.com/Lesterhau/ansoff/releases/latest/download/Ansoff-Setup.exe) |
| **Mac with an Apple chip** (M1, M2, M3, M4…) | [**Download for Mac (Apple chip)**](https://github.com/Lesterhau/ansoff/releases/latest/download/Ansoff-Mac-arm64.dmg) |
| **Older Mac with an Intel chip** | [**Download for Mac (Intel)**](https://github.com/Lesterhau/ansoff/releases/latest/download/Ansoff-Mac-x64.dmg) |

Not sure which Mac you have? Click the Apple menu (top-left corner of the screen) → **About This Mac**. If it says **Chip: Apple M…**, use the Apple chip download; if it says **Processor: Intel**, use the Intel one.

These links always give you the newest version.

## Install on Windows

1. Open your **Downloads** folder and double-click **Ansoff-Setup**.
2. Windows may show a blue box saying **"Windows protected your PC"**. It appears because the app isn't sold through Microsoft or signed by a big company, not because anything is wrong with it. Click **More info**, then **Run anyway**. (A Microsoft Store version without this warning is on the way.)
3. Click **Next** through the installer, then **Finish**. Ansoff opens, and you'll find it in the Start menu from now on.

The app updates itself when a new version comes out.

## Install on Mac

1. Open your **Downloads** folder and double-click the **Ansoff-Mac** file.
2. In the window that opens, drag **Ansoff** onto the **Applications** folder.
3. Open **Applications** and double-click **Ansoff**. The first time, your Mac will say it can't check the app for malicious software, because the app is new and not from a big company. Click **Done** (or **OK**).
4. Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to the message about Ansoff. Confirm with your password if asked. You only do this once.

On a Mac, download new versions from the links above when they come out.

## First time you open it: connect an AI

The app needs an AI to read search results. Each person uses their own account, so nobody pays for anyone else's scans.

1. The **Settings** window opens by itself, with **OpenRouter** selected. Pick it unless you already have an API key from OpenAI, Google or Anthropic. (A ChatGPT Plus, Gemini, Copilot or Claude Pro subscription can't be used by other apps.)
2. Click **Sign in with OpenRouter**. A page opens in your web browser.
3. Sign in, or create a free account. You can use your Google account.
4. Click **Authorize**. Go back to the app: it says **Connected ✓**.
5. Add credit at [openrouter.ai/settings/credits](https://openrouter.ai/settings/credits); $5 is plenty to start. The account is free and there's no subscription: each scan uses a little credit, and the app's connection stops at $10 of spending unless you change it.
6. Leave **Which models** on **Recommended** (or choose **Lowest cost** or **Best quality**).
7. Click **Test AI connection** to check, then close Settings and start scanning.

Never share an API key or paste it into ChatGPT or any other AI chat: it works like a password that can spend your money.

Optional: a free **Brave Search** key adds general web and news results. Get one at [brave.com/search/api](https://brave.com/search/api/) and paste it in Settings under **Search**.

Settings is always under **File → Settings** (Ctrl+, on Windows, Cmd+, on Mac).

## More options for AI and search keys

Instead of OpenRouter, you can paste your own key for OpenAI (ChatGPT), Google Gemini or Anthropic (Claude), or use any OpenAI-compatible service (Groq, or a local Ollama or LM Studio).

| What | Needed? | Where to get it |
|---|---|---|
| An AI provider: **OpenRouter** (sign-in button), or a key for **OpenAI**, **Google Gemini**, **Anthropic**, or an **OpenAI-compatible** endpoint | Yes, to read results | openrouter.ai, platform.openai.com, aistudio.google.com, console.anthropic.com |
| **Brave Search API** key | Recommended (web and news search) | brave.com/search/api |
| OpenAlex key, GitHub token | Optional (higher limits) | openalex.org, github.com/settings/tokens |

Chat subscriptions (ChatGPT Plus, the Gemini app, Microsoft Copilot, Claude Pro) don't include API access; AI use in this app is billed separately. Microsoft Copilot has no API for this, so Copilot users can sign in with OpenRouter instead.

Keys are encrypted with the operating system's key store (Windows DPAPI or the macOS Keychain) and are sent only to the service they belong to. The console page itself is blocked from making any network request; everything goes through the app.

## How the analysis works

**Negative space** finds the drivers people should be talking about but aren't. The AI maps the drivers a serious conversation would be expected to cover, the app counts how often your scan actually mentions each one (by sphere: mainstream, expert, policy, market, fringe), targeted probes tell a true silence apart from a gap in your sources, and the AI suggests why each silence exists.

## Updates and fixes

When you hear a fix is out, click **Get latest fixes** in the menu bar at the top of the window (on a Mac: **File → Get latest fixes**). It loads the newest scanning page right away and, on Windows, downloads the newest app version and asks to restart. No uninstalling.

- **Scanning page fixes** (new sources, features, model choices) come from this repository's `app/console.html` and `app/models.json`, by themselves each time the app starts, or right away with Get latest fixes.
- **New app versions** (Windows) install by themselves from new GitHub releases, or right away with Get latest fixes. On a Mac, Get latest fixes opens the download page when a new version is out.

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

Replacing a retired AI model: edit `app/models.json` and push to `main`. Installed apps pick it up with Get latest fixes, without a new version.

Getting rid of the Windows warning: see [docs/remove-windows-warning.md](docs/remove-windows-warning.md).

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
