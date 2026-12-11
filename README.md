<img src="public/icons/icon-192.png" width="96" height="96" alt="Chop Chop logo: a steaming pot with a lid, on violet">

# Chop Chop

**Paste any recipe link. Cook it one step at a time.**

| Cook mode, phone | Prep round, tablet | Amounts to double-check, phone |
|---|---|---|
| ![Cook mode on a phone, a timer running in the top bar](docs/screens/cook3-phone.png) | ![Prep round on a tablet, with gear and mise en place pictures](docs/screens/prep-tablet-land.png) | ![An amount to check, with See original and an inline edit](docs/screens/fix-phone.png) |

Recipe pages are hard to cook from. The amounts sit in a list at the top, each step crams three actions into one paragraph, and there's a lot of scrolling between you and the oven temperature. Then your hands are covered in flour right when you need to scroll.

So I built Chop Chop. It reads the recipe page and rewrites it for the kitchen: one action per step, the amounts inside each step, in type big enough to read from across the counter. The screen stays awake until you're done.

## What you get

- **One step at a time.** Each step says what to do and how much, so you never scroll back up to the ingredient list mid-stir.
- **A prep round first.** Pictures of every piece of gear and every prepped item (diced onion, zested lemon), plus servings scaling and metric or imperial, before you turn anything on.
- **A picture of the pan.** It fills up as you add each ingredient, with a key beside it, so you can tell at a glance what's already in.
- **Timers that stay put.** They live in the top bar and keep running while you move between steps.
- **Honest about guesses.** When the rewrite had to guess an amount, Chop Chop says so. **See original** jumps to that line on the creator's page, and **Edit** fixes it in place.
- **Credit stays with the creator.** Every recipe links back to the original page and names its author, and the last screen shows their photo of the dish, or a drawing when the page has none.
- **Saved recipes** sync between your paired devices and open offline.

| Cook mode, tablet | Finished dish, phone | Library, tablet |
|---|---|---|
| ![Cook mode on a tablet](docs/screens/cook3-tablet-land.png) | ![The finished dish of a demo recipe, drawn](docs/screens/done-demo-phone.png) | ![Library on a tablet](docs/screens/library-tablet-land.png) |

## Who it's for

Home cooks who find recipes online and cook from a phone or tablet propped against the backsplash. It runs as a web app on any phone or tablet and as an Android app.

One catch: importing a recipe uses an AI model, and that costs money. So my copy only imports for devices I've paired. If you want to import your own recipes, run your own copy (below). It's built to fit Cloudflare's free plan, and you set a monthly cap on AI spend.

## Try it

- **In your browser.** The [two demo recipes](https://chopchop.spirited-koala.workers.dev/) run with no sign-in. To import your own recipes, run your own copy (below).
- **On Android.** Download the newest `chopchop-<version>.apk` from [Releases](../../releases) and open it, or add `https://github.com/abhiroopb/chopchop` to [Obtainium](https://github.com/ImranR98/Obtainium) and it keeps itself updated.
- **Pairing.** If I sent you a pairing link, open it on your phone. It opens in the app, or you can paste the code on the pairing screen. One link pairs one device and expires within hours.

## How it works

1. You paste a link. A small server fetches the page and reads its recipe data, or the page text when there's none.
2. Claude Haiku 5.5 rewrites it into steps with the amounts inline. If a checker spots a dropped step, a lost oven temperature or an amount that doesn't add up, it retries with Claude Sonnet 5.5.
3. Anything still uncertain shows up as "1 amount to check" or "1 ingredient to place", with a link to the source line.
4. Pictures of gear, prepped items and dishes are drawn once as small SVGs and shared across every recipe, so each costs a fraction of a cent.

## How good is it?

I tested it on fifty real recipes from 29 sites: a spread of cuisines, baking, metric and imperial, short and long. A second AI model scored each rewrite against its source for amounts, steps, times and temperatures, and clarity. On the last full run, 45 of the 50 could be graded: 12 passed, 26 had minor issues and 7 failed. The failures went back into the rewrite prompt and the checker, which now catch a dropped oven temperature, 2/3 cup read as 2 cups and a timer set to the short end of a range. Losing a whole step was the hardest case. A step-coverage check added in the last round moved the three recipes that still failed up to a pass or a minor issue. A full run costs about a dollar. Every round, with scores, is in [docs/quality-test.md](docs/quality-test.md).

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

### What's in the box

- **The server** is a Cloudflare Worker (`src/`) that serves the app and a small API. Everything it keeps (recipes, devices, the cost log, the picture library and recipe photos) lives in one Cloudflare D1 database (`schema.sql`). Cloudflare's free plan covers it with no card on file.
- **The web app** (`public/`) is plain JavaScript with a service worker, so saved recipes open offline.
- **The budget.** The Worker checks a hard monthly AI cap (`MONTHLY_CAP_USD`, default $20) before every model call.
- **The drawings.** A strict allowlist rebuilds each SVG before it's stored, and the app shows it as an image, so a drawing can never run code.
- **Pairing.** The API only answers paired devices. A device pairs once with a one-use link, gets a random token, and the server keeps only that token's SHA-256 hash. Without a pairing link, the app shows the two demo recipes and the pairing screen, and can't import.
- **The Android app** (`android/`) is a small WebView wrapper that adds keep-screen-on, a buzz when a timer ends, "Share to Chop Chop" from any app, and opening pairing links in the app.

### Build the Android app

The build needs no Gradle: an Android SDK with build-tools 35.0.0 and platform android-36, and a JDK 17.

1. Point the app at your Worker: edit `app_host` and `app_url` in `android/res/values/strings.xml`.
2. Build and sign:

   ```sh
   SDK=/path/to/android-sdk JDK=/path/to/jdk17 KEYSTORE=/path/outside/the/repo/chopchop.jks bash android/build.sh
   ```

   The first run makes a signing key at `KEYSTORE` with its password next to it. Keep both out of git and back them up: Android only installs an update signed with the same key.
3. The APK is `android/build/chopchop-<version>.apk`. For each release, bump `android/version.txt` and build with `TAG=v<version>`. The build refuses a tag that doesn't match, sets the version name from it and the version code to major×10000 + minor×100 + patch, and fails if the signed APK reports anything else.

### iPhone and iPad

The `ios/` folder holds a SwiftUI shell for iPhone and iPad. Like the Android app, it loads the web app from your Worker and adds what a browser tab can't: the screen stays awake while you cook, and the phone gives a haptic tap when a timer ends. It's source only: there's no App Store or TestFlight build, so build it with Xcode.

<p>
  <img src="docs/ios/iphone-home.png" width="30%" alt="iPhone: the library with the two demo recipes">
  <img src="docs/ios/iphone-recipe.png" width="30%" alt="iPhone: the demo pasta recipe">
  <img src="docs/ios/iphone-cook.png" width="30%" alt="iPhone: cook mode on a step of the demo pasta">
</p>
<p>
  <img src="docs/ios/ipad-cook.png" width="60%" alt="iPad: cook mode on the demo pasta">
</p>

**Share to Chop Chop.** A Share Extension puts Chop Chop in the share sheet of Safari and other apps. It fills the import box with the shared link, and you check it and tap Import. iOS gives share extensions no supported way to open their app, so the extension asks iOS to open Chop Chop, and when iOS declines, it copies the link and tells you to paste it.

To build it:

1. Deploy your own Worker (above), then set `CHOPCHOP_HOST` to its host in the ChopChop target's Build Settings in Xcode (or in `ios/project.yml`, then run `xcodegen generate`). The app loads pages only from that host, and only that host gets the keep-awake and haptics bridge.
2. On a Mac, install Xcode 26. The app runs on iOS 17 or later.
3. Open `ios/ChopChop.xcodeproj`, pick an iPhone or iPad simulator, and press Run. The simulator needs no Apple account.

To pair it, open your pairing link with `https://<your host>/` swapped for `chopchop://`, or paste the code on the pairing screen.

To run it on your own iPhone or iPad, sign in with any Apple ID under Xcode > Settings > Accounts, pick your team under the ChopChop and ChopChopShare targets' Signing & Capabilities, and change both bundle identifiers to your own (the extension's must start with the app's). With a free Apple ID the app stops opening after 7 days until you build it again.

The project is generated from `ios/project.yml` by [XcodeGen](https://github.com/yonaskolb/XcodeGen), so edit that file and run `xcodegen generate` in `ios/` rather than changing the project in Xcode. Which pages load inside the app, where opened links go, and which link a share hands over live in the `ios/ChopChopKit` Swift package, which also tests on Linux (`swift test`). GitHub Actions builds the app and runs its tests on an iPhone and an iPad simulator on every change to `ios/`.

### Logo and icons

`brand/logo.svg` is the source for every icon. `node scripts/make_icons.mjs` rebuilds the web icons, favicon, Android launcher icon and `docs/social-preview.png` in a headless Chrome.

## Credits

Fonts: Archivo Black and Space Grotesk, both under the SIL Open Font License 1.1.

Recipes belong to their creators. Chop Chop stores a rewrite for your own cooking and always links back to the source.

The screenshots show the built-in demo recipes on an unpaired device.
