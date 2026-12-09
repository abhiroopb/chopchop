# Chop Chop

Paste any recipe link. Cook it one step at a time.

Chop Chop reads a recipe page, rewrites it into short steps with the right amounts inside each step, and gives you a
big-type cook mode for the kitchen: one step on screen, a timer that stays in the top bar, a picture of what is in the
pan, and the screen kept awake until you finish. It runs as a web app on any phone or tablet and as an Android app.

| Cook mode, phone | Prep round, tablet | Things to check, phone |
|---|---|---|
| ![Cook mode on a phone, a timer running in the top bar](docs/screens/cook3-phone.png) | ![Prep round on a tablet, with gear and mise en place pictures](docs/screens/prep-tablet-land.png) | ![An amount to check, with See original and an inline edit](docs/screens/fix-phone.png) |

| Cook mode, tablet | Finished dish, phone | Library, tablet |
|---|---|---|
| ![Cook mode on a tablet](docs/screens/cook3-tablet-land.png) | ![The finished dish of a demo recipe, drawn](docs/screens/done-demo-phone.png) | ![Library on a tablet](docs/screens/library-tablet-land.png) |

## What it does

- **Import any link.** The Worker fetches the page, reads its schema.org recipe data (or the page text when there is
  none), and asks Claude to rewrite it into steps. Every step carries its own amounts, so you never scroll back up to
  the ingredient list mid-cook.
- **Checks its own work, and lets you fix it.** A validator compares the rewrite with the source. Amounts the model
  had to guess show up as "1 amount to check", and an amount that no step uses shows up as "1 ingredient to place".
  Each one has **See original**, which opens the creator's page at that line, and **Edit**, which fixes the amount,
  unit, ingredient or step words in place and clears the check.
- **Prep round.** A picture of every piece of gear and every prepped item (diced onion, zested lemon), servings
  scaling and metric or imperial units before you start.
- **Cook mode.** One step at a time in large type, cues, and a running picture of the pan where each ingredient has
  its own shape and colour, with a key beside it. Timers live in the top bar and keep running from step to step.
  Two panes on a tablet.
- **The finished dish.** The last screen shows the creator's own photo, or a drawing when the page has none.
- **Saved recipes.** Heart a recipe on the card or in the recipe. The saved list syncs between your paired devices.
- **Credit stays with the creator.** Every recipe links back to the original page and names its author.

## How it is built

- A Cloudflare Worker (`src/`) serves the app and its small API. Recipes, devices and the cost log live in Workers KV.
- The web app (`public/`) is plain JavaScript with a service worker, so saved recipes open offline.
- The rewrite uses Claude Haiku 5.5 first and moves to Claude Sonnet 5.5 only when the validator rejects the result.
- The Worker enforces a hard monthly AI budget (`MONTHLY_CAP_USD`, default $20) before every model call.
- Pictures come from a shared library: Claude Haiku 5.5 draws each piece of gear, prepped item or dish once as a small
  SVG in the app's style (about $0.0004 each), and every recipe reuses it. A strict allowlist rebuilds each drawing
  before it is stored, and the app shows it as an image, so a drawing can never run code.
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

Fifty real recipes from 29 sites, spread across cuisines, baking and cooking, metric and imperial, and short and long
recipes. Claude Haiku 5.5 grades each rewrite against its source for amounts, steps, times and temperatures, and
clarity (1 to 5 each), and Claude Sonnet 5.5 regrades every sixth one to check the grader. A deterministic lint checks
the rendering (long steps, timers missing from timed steps, items in the pan before any step adds them).

First run, Dec 8 2026: 46 of 50 graded (two sites refused the Worker and two pages could not be read). 3 pass, 29 minor, 14 fail. Mean scores: amounts
3.5, steps 3.7, times and temperatures 3.8, clarity 3.0. The run cost $0.97. The failures it found (a 480-minute soak
timer, cups converted to grams, a dropped "optional", a stock used twice) are fixed in the rewrite prompt and the
validator, and the grader was tightened after it marked the app's own amount chips as clarity problems.

## Credits

Fonts: Archivo Black and Space Grotesk, both under the SIL Open Font License 1.1.
Recipes belong to their creators. Chop Chop stores a rewrite for your own cooking and always links back to the source.
