# CS2 Discord Bot

Type `/faceit`, press Tab, then pick a FACEIT nickname and a period:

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

Anyone who lost Elo also gets a random laughing cat. The GIF links are in `CAT_GIFS` in `src/card.ts`.

It lists up to 30 matches with the score, kills/deaths/assists, K/D and ADR. Click a match to open it on FACEIT. With more than 10, the card is wider: it also adds up each map, and shows each match's headshots and date. Wide cards may not fit on a phone. With more than 12, the rest are on a second card below, because Discord limits the text in one message.

Names you looked up recently are suggested first. The periods are:

- last 24 hours
- last 7 days
- last 30 days
- last 30 matches

The 7 and 30 day periods start at midnight, Istanbul time. To change that, edit `TIME_ZONE` in `src/time.ts`.

## Setup

The bot runs on [Cloudflare Workers](https://workers.cloudflare.com), so your PC can be off. The free plan is enough. You need a Cloudflare account, and [Node.js](https://nodejs.org) 24 or newer for the setup.

1. **Create the bot.** At [discord.com/developers](https://discord.com/developers/applications), click **New Application**. Under **Bot**, click **Reset Token** and copy the token.
2. **Invite it.** Under **OAuth2 > URL Generator**, tick `bot` and `applications.commands`, then **View Channels** below. Open the generated link and choose your server. Anyone else can add the bot with the same link, and `/faceit` works in every server that has it. Without **View Channels**, the bot may be missing from the member list.
3. **Get a FACEIT key.** At [developers.faceit.com](https://developers.faceit.com), create an app, then create a **server-side** API key.
4. **Fill in `.env`.** Copy `.env.example` to `.env` and paste in the two values. Keep this file private: anyone with the token controls your bot.
5. **Install, and log in to Cloudflare.**

   ```powershell
   npm install
   npx wrangler@4 login
   ```

6. **Create the database.** Put the `database_id` that the first command prints in `wrangler.jsonc`, then run the second.

   ```powershell
   npx wrangler@4 d1 create cs2-discord-bot
   npx wrangler@4 d1 migrations apply cs2-discord-bot --remote
   ```

7. **Put the bot online.** The second command prints its address, which ends in `workers.dev`. The last two ask for the FACEIT key and the Discord token, which Cloudflare then stores as secrets.

   ```powershell
   npm run setup
   npm run deploy
   npx wrangler@4 secret put FACEIT_API_KEY
   npx wrangler@4 secret put DISCORD_TOKEN
   ```

8. **Give Discord the address.** Use the one from step 7:

   ```powershell
   npm run setup -- https://cs2-discord-bot.example.workers.dev
   ```

The bot shows as online within about 5 minutes. `/faceit` works even when it looks offline.

To look online, it stays connected to Discord from a Cloudflare Durable Object, which uses about 85% of the free plan's daily allowance for those. After a deploy it may look offline for a few minutes. To change the status under its name, edit `STATUS` in `src/presence.ts`. If you reset the Discord token, update it in `.env` and run the last command of step 7 again.

To test only the FACEIT key, run `npm run check -- Nihil-`.

## How Elo gain works

FACEIT's official API gives only a player's current Elo, so the bot saves it every 5 minutes and compares. This means:

- A player is tracked from their first `/faceit` lookup. Look up all your friends once to get started.
- Matches played before that are estimated at 29 Elo each, the average of 90 real matches. The reply then says "(estimated)". Single matches usually move Elo by 20 to 36.
- If the checks failed at a moment that matters, for example because FACEIT was down, the matches they missed may be estimated the same way.
- Each check covers 25 players. With more, they take turns, so each is checked less often.
- Right after a match, FACEIT may need a moment to update Elo.

Saved data is in the Cloudflare database `cs2-discord-bot`.

There is also a website that shows similar numbers: [cs2.projectgloria.online](https://cs2.projectgloria.online). It is a [separate project](https://github.com/projectGloria/cs2Stats).

## Changing it

After changing the code, run `npm run deploy`. After changing the command's options, also run `npm run setup`. To see errors as they happen, run `npx wrangler@4 tail`.

Cloudflare's free plan allows 10 ms of processing per command, with some slack. Most lookups fit. Those with over 100 matches in 30 days took 10 to 30 ms, and all of them still worked in tests. If Cloudflare ever stops one, Discord keeps showing that the bot is thinking.

## Development

```powershell
npm test
npm run typecheck
```

## Icons

`npm run setup` adds the pictures in `assets/maps`, `assets/score`, `assets/levels` and `assets/elo` to the bot's Discord application as emojis. To add a map, put a PNG named after it in `assets/maps`, such as `de_train.png`, then run `npm run setup` and `npm run deploy`. Maps without a picture show only their name. `blank.png` is an invisible spacer that helps place the list titles.

The win, loss, score and Elo icons are our own. The level icons are FACEIT's artwork, with a white number. The map icons are Valve's artwork from Counter-Strike 2, taken from [MurkyYT/cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons).
