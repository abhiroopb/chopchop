<img src="public/icons/icon-192.png" width="96" height="96" alt="Chop Chop logo: a steaming pot with a lid, on violet">

# Chop Chop

Paste any recipe link. Cook it one step at a time.

Chop Chop reads a recipe page, rewrites it into short steps with the right amounts inside each step, and gives you a
big-type cook mode for the kitchen: one step on screen, a timer that stays in the top bar, a picture of what is in the
pan, and the screen kept awake until you finish. It runs as a web app on any phone or tablet and as an Android app.
An iPhone and iPad version is in `ios/` for anyone who wants to build it.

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

- A Cloudflare Worker (`src/`) serves the app and its small API. Everything it keeps (recipes, devices, the cost log,
  the picture library and recipe photos) lives in one Cloudflare D1 database (`schema.sql`), which Cloudflare's free plan
  covers with no card on file.
- The web app (`public/`) is plain JavaScript with a service worker, so saved recipes open offline.
- The rewrite uses Claude Haiku 5.5 first and moves to Claude Sonnet 5.5 only when the validator rejects the result.
- The Worker enforces a hard monthly AI budget (`MONTHLY_CAP_USD`, default $20) before every model call.
- Pictures come from a shared library: Claude Haiku 5.5 draws each piece of gear, prepped item or dish once as a small
  SVG in the app's style (about $0.0004 each), and every recipe reuses it. A strict allowlist rebuilds each drawing
  before it is stored, and the app shows it as an image, so a drawing can never run code.
- The Android app (`android/`) is a small WebView wrapper. It adds a native keep-screen-on, vibration when a timer ends,
  "Share to Chop Chop" from any app, and opening pairing links in the app.
- The iPhone and iPad app (`ios/`) is the same kind of wrapper in SwiftUI and WKWebView, with keep-screen-on, haptic
  taps for the timer and a Share Extension. It is source only (see "iPhone and iPad" below).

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

Releases 1.0.0 to 1.1.2 all reported version 1.0.0 inside the app, so Obtainium kept offering an update it had
already installed. 1.1.3 reports its real version: tap **Update** once and the entry reads up to date.

### Pair it

Open the pairing link you were given. It opens in the app, or paste the code on the pairing screen. One link pairs one
device and expires within hours.

## Run your own

You need Node 22.5+ (the tests use Node's built-in SQLite), a Cloudflare account and an Anthropic API key.

```sh
npm install
npm test

npx wrangler login
npx wrangler d1 create chopchop                 # put the database_id it prints in wrangler.toml
npx wrangler d1 execute DB --remote --file schema.sql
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
3. The APK is `android/build/chopchop-<version>.apk`. For each release, bump `android/version.txt` and build with
   `TAG=v<version>`: the build refuses a tag that doesn't match, sets the version name from it and the version code to
   major×10000 + minor×100 + patch, and fails if the signed APK reports anything else.

## iPhone and iPad

The `ios/` folder holds a SwiftUI shell for iPhone and iPad. Like the Android app, it loads the web app from your Worker
and adds what a browser tab can't: the screen stays awake while you cook, and a timer that ends taps the phone. It is
source only: there is no App Store or TestFlight build, so build it yourself with Xcode.

**Share to Chop Chop.** A Share Extension puts Chop Chop in the share sheet of Safari and other apps. Like Android's
share target, it only fills the import box with the shared link, and you check it and tap Import. iOS gives share
extensions no supported way to open their app, so the extension asks iOS to open Chop Chop, and when iOS declines it
copies the link and tells you to paste it into the import box.

<p>
  <img src="docs/ios/iphone-home.png" width="30%" alt="iPhone: the library with the two demo recipes">
  <img src="docs/ios/iphone-recipe.png" width="30%" alt="iPhone: the demo pasta recipe">
  <img src="docs/ios/iphone-cook.png" width="30%" alt="iPhone: cook mode on a step of the demo pasta">
</p>
<p>
  <img src="docs/ios/ipad-cook.png" width="60%" alt="iPad: cook mode on the demo pasta">
</p>

The screenshots show the built-in demo recipes on an unpaired device.

### Build it yourself

1. Deploy your own Worker (above), then set `CHOPCHOP_HOST` to its host in the ChopChop target's Build Settings in Xcode
   (or in `ios/project.yml`, then run `xcodegen generate`). The app loads pages only from that host, and only that host
   gets the keep-awake and haptics bridge.
2. On a Mac, install Xcode 26 (from the Mac App Store). The app runs on iOS 17 or later.
3. Open `ios/ChopChop.xcodeproj`, pick an iPhone or iPad simulator, and press Run. The simulator needs no Apple account.

To pair it, open your pairing link with `https://<your host>/` swapped for `chopchop://`, or paste the code on the
pairing screen.

To run it on your own iPhone or iPad, sign in with any Apple ID under Xcode > Settings > Accounts, then pick your team
under the ChopChop and ChopChopShare targets' Signing & Capabilities and change both bundle identifiers to your own
(the extension's must start with the app's). With a free
Apple ID the app stops opening after 7 days until you build it again.

The project is generated from `ios/project.yml` by [XcodeGen](https://github.com/yonaskolb/XcodeGen). Edit that file and
run `xcodegen generate` in `ios/`, rather than changing the project in Xcode. Which pages load inside the app, and where
opened links go, and which link a share hands over, live in the `ios/ChopChopKit` Swift package, which also tests on Linux (`swift test` in
`ios/ChopChopKit`). GitHub Actions builds the app and runs its tests on an iPhone and an iPad simulator on every change
to `ios/`.

## Quality test

Fifty real recipes from 29 sites, spread across cuisines, baking and cooking, metric and imperial, and short and long
recipes. Claude Haiku 5.5 grades each rewrite against its source for amounts, steps, times and temperatures, and
clarity (1 to 5 each). With `--sonnet`, Claude Sonnet 5.5 also regrades every sixth one to check the grader. A deterministic lint checks
the rendering (long steps, timers missing from timed steps, items in the pan before any step adds them).

First run, Dec 8 2026: 46 of 50 graded (two sites refused the Worker and two pages could not be read). 3 pass, 29 minor, 14 fail. Mean scores: amounts
3.5, steps 3.7, times and temperatures 3.8, clarity 3.0. The run cost $0.97. The failures it found (a 480-minute soak
timer, cups converted to grams, a dropped "optional", a stock used twice) are fixed in the rewrite prompt and the
validator, and the grader was tightened after it marked the app's own amount chips as clarity problems.

Second run, Dec 9 2026, after those fixes, with Haiku grading alone: 45 of 50 graded (four pages refused the Worker
and one could not be read). 12 pass, 26 minor, 7 fail. Mean scores: amounts 4.0, steps 4.1, times and temperatures
4.2, clarity 3.5. The imports and grading cost $0.99. The seven failures are a dropped oven temperature, a dropped
2-hour chill, 2/3 cup of sugar written as 2 cups, a sauce amount that differs between the list and the step, toppings
placed after the bake, a bake timer set to the short end of its range, and one grader complaint about a repeated
ingredient name.

Third run, Dec 9 2026, on those seven only. The import now catches an oven temperature the rewrite dropped (and
retries with Claude Sonnet 5.5), puts back an amount the model misread from its own ingredient line (2/3 cup read as
2), moves a timer to the long end of a range the recipe states, starts the page-text window at the recipe rather than
a reader's comment, and stops a unit repeating in a name ("5 clove garlic cloves"). Result: 2 pass, 2 minor, 3 fail.
The oven temperature, the 2/3 cup and the bake timer are fixed. The three still failing lost whole steps or split an
amount between two pizzas, which the checks do not catch yet. The rerun cost $0.19.

Fourth run, Dec 9 2026, on those three. The validator now compares step coverage: a source method step that no run
of rewrite steps carries counts as left out (storage notes, serving ideas, tips and first-person asides are never
judged). It also flags an ingredient whose step amounts add up to well under its total, converts step units before
adding them up, ignores ingredient lines that are only notes, and clears an amount the model gave a line that has
none. The Sonnet retry is told which method steps and ingredient lines the first rewrite missed, by number only. Over
the stored library this changes the verdict only on recipes with real losses. Result: Pavlova Bombs pass (Haiku
alone), pizza dough and focaccia minor. The rerun cost $0.29.

## Logo and icons

`brand/logo.svg` is the source for every icon. `node scripts/make_icons.mjs` rebuilds the web icons, favicon, Android
launcher icon (adaptive layers and legacy PNGs) and `docs/social-preview.png` in a headless Chrome.

## Credits

Fonts: Archivo Black and Space Grotesk, both under the SIL Open Font License 1.1.
Recipes belong to their creators. Chop Chop stores a rewrite for your own cooking and always links back to the source.
