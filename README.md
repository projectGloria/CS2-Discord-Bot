# CS2 Discord Bot

Type `/faceit`, press Tab, and pick a FACEIT nickname:

> **Nihil-**
> 🇪🇪 EU, level 4, **1010**
> **Last 24 hours** · 3 Dec - 4 Dec
> Elo change
> **-30** (red for a loss, green for a gain)
> 1040 → 1010
> Played 5 · Won / Lost 2 / 3 · Win rate 40%
> K/D 0.96 · ADR 78 · Headshots 41%
> 🟥 5:13 `Cache     13/18/3 0.72   75`
> 🟩 13:9 `Dust 2    19/15/3 1.27   92`
> ...

Anyone who lost Elo also gets a random laughing cat. The GIF links are in `CAT_GIFS` in `src/format.ts`.

It lists up to 30 matches with the score, kills/deaths/assists, K/D and ADR. Click a match to open it on FACEIT. With more than 10, the card is wider: it also adds up each map, and shows each match's headshots and date. Wide cards may not fit on a phone. With more than 12, the rest are on a second card below, because Discord limits the text in one message.

Names you looked up recently are suggested first. It covers the last 24 hours unless you also pick a `period`:

- last 24 hours
- last 7 days
- last 30 days
- last 30 matches

The 7 and 30 day periods start at midnight, on the clock of the computer running the bot.

## Setup

You need [Node.js](https://nodejs.org) 24 or newer.

1. **Create the bot.** At [discord.com/developers](https://discord.com/developers/applications), click **New Application**. Under **Bot**, click **Reset Token** and copy the token.
2. **Invite it.** Under **OAuth2 > URL Generator**, tick `bot` and `applications.commands`. Open the generated link and choose your server. It needs no extra permissions, but it only appears in the member list of channels it can view.
3. **Get your server ID.** In Discord, turn on **Settings > Advanced > Developer Mode**, then right-click your server and choose **Copy Server ID**.
4. **Get a FACEIT key.** At [developers.faceit.com](https://developers.faceit.com), create an app, then create a **server-side** API key.
5. **Fill in `.env`.** Copy `.env.example` to `.env` and paste in the three values. Keep this file private: anyone with the token controls your bot.

Then install and start it:

```powershell
npm install
npm start
```

To test only the FACEIT key, run `npm run check -- Nihil-`.

## How Elo gain works

FACEIT's official API gives only a player's current Elo, so the bot saves it every 5 minutes and compares. This means:

- A player is tracked from their first `/faceit` lookup. Look up all your friends once to get started.
- Matches played before that are estimated at 29 Elo each, the average of 90 real matches. The reply then says "(estimated)". Single matches usually move Elo by 20 to 36.
- Elo is only saved while the bot is running. If it was off at a moment that matters, the matches it missed may be estimated the same way.
- Right after a match, FACEIT may need a moment to update Elo.

Saved data is in `data/bot.db`.

## Webpage

The same numbers, without Discord: type a nickname at [projectgloria.github.io/CS2-Discord-Bot](https://projectgloria.github.io/CS2-Discord-Bot/). It does not need the bot to be running. Links such as `?player=Nihil-&period=week` can be shared.

The page does not see the Elo the bot saved. It remembers Elo in each visitor's own browser, at every lookup, and estimates the rest.

Click a match to see everyone's stats.

Friends' pictures appear next to the maps they played together. To change who counts as a friend, edit the FACEIT player IDs in `web/friends.ts`.

To try it on your own computer, with the key already in `.env`:

```powershell
npm run web
```

To put it online (once):

Everyone can read what is in a webpage, so the FACEIT key cannot be in it. Instead, the page asks a small relay (`relay/relay.ts`), which adds the key and asks FACEIT. The relay runs on Cloudflare's free plan and only answers this page.

1. Create a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and log in from this folder:

   ```powershell
   npx wrangler@4 login
   ```

2. Put the relay online. Repeat this after changing anything in `relay/`:

   ```powershell
   npx wrangler@4 deploy --config relay/wrangler.jsonc
   ```

3. Store the key. Paste the same FACEIT key as in `.env` when asked:

   ```powershell
   npx wrangler@4 secret put FACEIT_API_KEY --config relay/wrangler.jsonc
   ```

4. On GitHub, under **Settings > Secrets and variables > Actions > Variables**, add the address it printed (`https://elo-check-relay.….workers.dev`) as `FACEIT_RELAY_URL`.
5. Under **Settings > Pages**, set **Source** to **GitHub Actions**.

After that, every push to `main` updates the page. If the page gets another address, change `PAGE_ORIGIN` in `relay/relay.ts`.

## Keeping it running

The bot runs on your computer, not on Discord. It works while your own Discord is closed, but stops if the PC sleeps or shuts down, or if you close its window.

To start it when you log in to Windows (optional):

1. Press Win+R and enter `shell:startup`.
2. In that folder, create a shortcut with this target, using your own path:
   `cmd /k "cd /d C:\path\to\CS2-Discord-Bot && npm start"`

## Development

```powershell
npm test
npm run typecheck
```

## Icons

On first start, the bot adds the pictures in `assets/maps`, `assets/score`, `assets/levels` and `assets/elo` to its own Discord application as emojis. To add a map, put a PNG named after it in `assets/maps`, such as `de_train.png`, and restart the bot. Maps without a picture show only their name. For the webpage, also add the map to `MAP_ICONS` in `web/view.ts`. `blank.png` is an invisible spacer that helps place the list titles.

The win, loss, score and Elo icons are our own. The level icons are FACEIT's artwork, with a white number. The map icons are Valve's artwork from Counter-Strike 2, taken from [MurkyYT/cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons). The Steam and FACEIT logos in `assets/links` are from [Simple Icons](https://simpleicons.org).
