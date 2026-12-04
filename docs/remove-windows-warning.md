# Getting rid of "Windows protected your PC"

Windows shows that blue box for any app that isn't signed by a publisher Windows already trusts. It can't be turned off from inside the app. There are three ways to make it go away, and each needs an account in the maintainer's name, which only the maintainer can create.

## Option A (recommended, free): the Microsoft Store

Apps installed from the Microsoft Store are signed by Microsoft, so Windows shows no warning at all. Classmates click **Get** in the Store and it installs like any other app. A developer account for individuals costs nothing.

What you do (about 30 minutes, then Microsoft takes a few days to check your identity and the app):

1. Go to [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com), click **Get started**, and sign up as an **Individual** with your Microsoft account. Follow the identity check it asks for.
2. In [Partner Center](https://partner.microsoft.com/dashboard), open **Apps and games → New product → MSIX or PWA app**, and reserve the name **Ansoff**.
3. Open the new app, then **Product management → Product identity**. Keep that page open; it shows three values:
   - `Package/Identity/Name`
   - `Package/Identity/Publisher` (starts with `CN=`)
   - `Package/Properties/PublisherDisplayName`
4. On GitHub, open the repository → **Settings → Secrets and variables → Actions → Variables** tab → **New repository variable**, and add these three (they're not secret; they're printed inside the app package anyway):

   | Name | Value |
   |---|---|
   | `STORE_IDENTITY_NAME` | the `Package/Identity/Name` value |
   | `STORE_PUBLISHER` | the `Package/Identity/Publisher` value |
   | `STORE_PUBLISHER_NAME` | the `Package/Properties/PublisherDisplayName` value |

5. Tell Claude it's done. The next release also builds **Ansoff-Store.appx**, kept on the workflow run's page under **Artifacts → microsoft-store-package**.
6. Back in Partner Center, click **Start your submission**: set the price to **Free**, fill in the age rating questions and a short store description, add one screenshot, and upload the `.appx` file under **Packages**. Submit. If it asks for a privacy policy link, ask Claude to write one.

After that, share the Store link instead of the download link.

Good to know:

- Store installs get new app **versions** through the Store, and each new version goes through a quick Microsoft review (usually within a day or two). Fixes to the scanning page ("Get latest fixes") still arrive instantly, because they don't change the app itself.
- The download from GitHub keeps working for anyone who prefers it (with the warning).

## Option B (paid): sign the GitHub download

- **Azure Artifact Signing**, about $10 a month. Available to individuals in the USA and Canada, after an identity check. The warning doesn't vanish on day one: Windows builds trust as more people install the signed app.
- **A code-signing certificate** from a certificate company, roughly $150 to $300 a year, which also has to build trust over time.

## Option C (free, by application): SignPath Foundation

SignPath signs open-source projects for free. The project would need an open-source license and an application that they approve. Their certificate is widely trusted, so warnings mostly stop.

Option A is the only route that is free, certain, and removes the warning right away.
