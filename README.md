# Chop Chop

Paste any recipe link. Cook it one step at a time.

Chop Chop reads a recipe page, rewrites it into short steps with the right amounts inside each step, and gives you a
big-type cook mode for the kitchen: one step on screen, a timer button when the step has a time, a picture of what is
in the pan, and the screen kept awake until you finish. It runs as a web app on any phone or tablet and as an Android app.

| Cook mode, tablet | Library, tablet | Check panel, phone |
|---|---|---|
| ![Cook mode on a tablet](docs/screens/cook-tablet-land.png) | ![Library on a tablet](docs/screens/library-tablet-land.png) | ![Amounts to check on a phone](docs/screens/check-phone.png) |

| Saved recipes, phone | Cook mode, tablet portrait | Prep round, tablet |
|---|---|---|
| ![Saved recipes on a phone](docs/screens/saved-phone.png) | ![Cook mode, tablet portrait](docs/screens/cook-tablet-port.png) | ![Prep round on a tablet](docs/screens/prep-tablet-land.png) |

## What it does

- **Import any link.** The Worker fetches the page, reads its schema.org recipe data (or the page text when there is
  none), and asks Claude to rewrite it into steps. Every step carries its own amounts, so you never scroll back up to
  the ingredient list mid-cook.
- **Checks its own work.** A validator compares the rewrite with the source. Amounts the model had to guess show up
  as "1 amount to check", and an amount that no step uses shows up as "1 ingredient to place". Tap the label to jump
  to the check panel.
- **Prep round.** Mise en place checklist, gear list, servings scaling and metric or imperial units before you start.
- **Cook mode.** One step at a time in large type, timers, cues, a running picture of the pan, and the next step
  previewed underneath. Two panes on a tablet.
- **Saved recipes.** Heart a recipe on the card or in the recipe. The saved list syncs between your paired devices.
- **Credit stays with the creator.** Every recipe links back to the original page and names its author.

## How it is built

- A Cloudflare Worker (`src/`) serves the app and its small API. Recipes, devices and the cost log live in Workers KV.
- The web app (`public/`) is plain JavaScript with a service worker, so saved recipes open offline.
- The rewrite uses Claude Haiku 5.5 first and moves to Claude Sonnet 5.5 only when the validator rejects the result.
- The Worker enforces a hard monthly AI budget (`MONTHLY_CAP_USD`, default $20) before every model call.
- The Android app (`android/`) is a small WebView wrapper. It adds a native keep-screen-on, vibration when a timer ends,
  "Share to Chop Chop" from any app, and opening pairing links in the app.

## Who can use it

The API only answers paired devices. A device pairs once with a one-use link from the owner, gets a random device
token, and the server stores only that token's SHA-256 hash. Installing the app is not enough to import recipes or spend
the owner's AI budget: without a pairing link the app shows the pairing screen and nothing else.

If you want your own Chop Chop, deploy your own Worker (below) and build the Android app against it.

## Install on Android

### From the releases page

Download the newest `chopchop-<version>.apk` from [Releases](../../releases) and open it. Android asks once to allow
installs from your browser or file manager.

### With Obtainium (updates itself)

1. Install [Obtainium](https://github.com/ImranR98/Obtainium).
2. Tap **Add app** and paste `https://github.com/abhiroopb/chopchop`.
3. Tap **Add**, then **Install**. Obtainium checks this repo's releases and offers each new version.

### Pair it

Open the pairing link you were given. It opens in the app, or paste the code on the pairing screen. One link pairs one
device and expires within hours.

## Run your own

You need Node 20+, a Cloudflare account and an Anthropic API key.

```sh
npm install
npm test

npx wrangler login
npx wrangler kv namespace create chopchop       # put the id it prints in wrangler.toml
# set OWN_HOST in wrangler.toml to chopchop.<your-subdomain>.workers.dev
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler deploy

node scripts/admin.mjs pair-link                # a one-use link for your phone
node scripts/admin.mjs devices                  # list or --revoke devices
node scripts/admin.mjs costs                    # this month's AI spend against the cap
```

### Build the Android app

The build needs no Gradle: an Android SDK with build-tools 35.0.0 and platform android-36, and a JDK 17.

1. Point the app at your Worker: edit `app_host` and `app_url` in `android/res/values/strings.xml`.
2. Build and sign:

   ```sh
   SDK=/path/to/android-sdk JDK=/path/to/jdk17 KEYSTORE=/path/outside/the/repo/chopchop.jks bash android/build.sh
   ```

   The first run makes a signing key at `KEYSTORE` with its password next to it. Keep both out of git and back them up:
   Android only installs an update signed with the same key.
3. The APK is `android/build/chopchop-<version>.apk`. Bump `android/version.txt` for each release.

## Quality test

QUALITY_SECTION

## Credits

Fonts: Archivo Black and Space Grotesk, both under the SIL Open Font License 1.1.
Recipes belong to their creators. Chop Chop stores a rewrite for your own cooking and always links back to the source.
