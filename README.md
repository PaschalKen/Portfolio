# paschalezenwobi.vercel.app

My personal site: projects, experience, a blog, and a **Now** page with live data — what I'm playing on Spotify and how many steps my watch has counted today.

**Live:** [paschalezenwobi.vercel.app](https://paschalezenwobi.vercel.app)

Built with Next.js 16 (App Router, Cache Components), TypeScript and Tailwind CSS v4, hosted on Vercel.

---

## Pages

| Route | What it shows | Data comes from |
|---|---|---|
| `/` | Avatar, intro, a live strip (current song and steps), featured projects, experience at a glance | `src/content/profile.ts`, `timeline.ts`, live data |
| `/projects` | Every project, newest first, with tags, links and "Read more" for long write-ups | `src/content/timeline.ts` |
| `/experience` | Work history, newest first | `src/content/timeline.ts` |
| `/now` | Live Spotify, live step count, GitHub contributions, latest blog post, currently, uses | Spotify API, Upstash, GitHub GraphQL, `src/content/now.ts` |
| `/blog`, `/blog/[slug]` | Posts with reading time, code highlighting, and an RSS feed at `/blog/rss.xml` | `src/content/posts/*.mdx` |

Content is plain TypeScript in `src/content/`, typed so a missing field fails the build rather than the page. Projects and roles both live in `timeline.ts` (one dated list); add an entry and it appears on Projects or Experience automatically, and on the home page if marked `featured`.

**Writing a post:** add `src/content/posts/<slug>.mdx` starting with front matter (`title`, `date` as `YYYY-MM-DD`, optional `summary`, optional `draft: true`), then push. It appears on `/blog`, in the RSS feed and on the Now page's Blog tile on the next deploy. Locally, restart `npm run dev` to pick up new files.

---

## How the live data works

Both live integrations follow the same rules: **secrets stay on the server**, **results are cached and shared by every visitor** (so traffic never multiplies API calls), and **a failure hides one tile instead of breaking the page or the build**.

### 1. Spotify — "Listening on Spotify"

```
Browser ──every 5s──▶ /api/spotify/now-playing ──▶ Spotify Web API
   ▲                         │
   └──── song, progress ─────┘   (one Spotify call shared by all visitors per 3s)
```

- **Now playing** (`src/components/now/now-playing.tsx`) polls `/api/spotify/now-playing` every 5 seconds while the tab is visible, and again the moment the current song should end, so track changes show within a second or two. A progress bar ticks locally between polls.
- **Top artists and recently played** (`src/components/now/listening.tsx`) are rendered on the server and cached (minutes for recent tracks, hours for top artists).
- **Auth** (`src/lib/spotify.ts`): a long-lived refresh token, created once with `npm run spotify:auth`, is exchanged for a short-lived access token, cached for ~50 minutes.

### 2. Steps — "👟 Steps"

Samsung Health has no web API, so the data has to leave the phone. A small Android app I wrote, **[steps-uploader](#the-phone-app)**, does that:

```
Galaxy Watch
    │  syncs
    ▼
Samsung Health ──▶ Health Connect          (Android's on-device health store)
                        │  read by
                        ▼
                  steps-uploader app       (hourly, in the background)
                        │  POST /api/steps  + secret key
                        ▼
                  this site ──▶ Upstash Redis   (one number per day)
                        │
                        ▼
                  /now  👟 6,240 today · 48,210 in the last 7 days
```

- **`POST /api/steps`** (`src/app/api/steps/route.ts`) accepts `{ "days": [{ "date": "2026-10-29", "steps": 6240 }] }`. It checks a shared secret (`Authorization: Bearer …`, compared in constant time), validates every date and count, saves to Upstash, then calls `revalidateTag("steps")` so the next visit shows the new number immediately.
- **Self-healing:** the phone resends the last 7 days on every upload, so a missed hour or a day offline fixes itself on the next successful send.
- **Audit trail:** every upload is also logged to the Redis list `steps:log` (time, `manual` or `scheduled` from the app's `X-Steps-Trigger` header, latest day's count; last 500 kept). Run `npm run steps:log` (or `npm run steps:log -- 200`) to see recent uploads, the gaps between them, and a 24-hour summary of how often the hourly job actually ran.
- **Storage** (`src/lib/steps.ts`): one Redis hash, `steps:daily`, mapping date → steps. The tile shows the latest day (labelled "today" when it is today in the visitor's time zone) and the total for the last 7 calendar days.
- **Health Connect de-duplicates** watch and phone steps, so the numbers match Samsung Health.

### The phone app

Lives in a separate project: `steps-uploader` (Kotlin, Jetpack Compose, Health Connect, WorkManager). It only requests **read** access to **steps**; nothing else leaves the phone. See its own README for setup.

---

## Running it locally

```bash
npm install
cp .env.example .env.local   # then fill in the values below
npm run dev                  # http://localhost:3000
```

Everything except the live tiles works with an empty `.env.local`; those tiles simply stay hidden.

### Environment variables

| Variable | Used for | Where to get it |
|---|---|---|
| `SPOTIFY_CLIENT_ID` | Spotify | [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) → your app → Settings |
| `SPOTIFY_CLIENT_SECRET` | Spotify | same place |
| `SPOTIFY_REFRESH_TOKEN` | Spotify | run `npm run spotify:auth` and approve in the browser |
| `UPSTASH_REDIS_REST_URL` | Steps storage | [upstash.com](https://upstash.com) → Redis database → REST API |
| `UPSTASH_REDIS_REST_TOKEN` | Steps storage | same place |
| `STEPS_API_KEY` | Shared secret with the phone app | any long random string, e.g. `openssl rand -hex 32` |
| `GITHUB_TOKEN` | </> GitHub contributions tile | github.com → Settings → Developer settings → Fine-grained tokens; **Public repositories (read-only)**, no other permissions |

`.env.local` is git-ignored. In Vercel these go under **Settings → Environments → Production**, pasted **without quotes**, and only apply to deploys made after they're saved.

### Spotify app setup (once)

1. Create an app at developer.spotify.com/dashboard, tick **Web API**, and add the redirect URI `http://127.0.0.1:8888/callback` (Spotify no longer accepts `localhost`).
2. Put the client ID and secret in `.env.local`.
3. `npm run spotify:auth` → open the printed link → approve → paste the printed `SPOTIFY_REFRESH_TOKEN` into `.env.local` (and Vercel).

---

## Deploying

Pushing to `main` deploys to Vercel automatically. Other branches get preview URLs and only go live once merged into `main`.

**Analytics:** [Vercel Web Analytics](https://vercel.com/docs/analytics) (`<Analytics />` in `src/app/layout.tsx`) records page views, referrers, countries and devices without cookies, so no consent banner is needed. It must be enabled once in the Vercel project's **Analytics** tab, and only reports from Vercel deployments, never from `npm run dev`.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Spotify tile says "Spotify stats will show here…" on the live site | Vercel env vars wrong or not redeployed. Vercel **Logs** → search `spotify`: `invalid_client` = ID/secret, `invalid_grant` = refresh token |
| Phone app: **Upload failed (HTTP 404)** | The site with `/api/steps` isn't deployed yet |
| Phone app: **HTTP 401** | `STEPS_API_KEY` differs between Vercel and the app's `local.properties` |
| Phone app: **HTTP 503** | Upstash variables wrong on Vercel |
| Steps tile hidden | No data in Upstash yet, or Upstash unreachable (check Logs for `[steps]`) |

## Project layout

```
src/
  app/
    api/spotify/now-playing/  live "now playing" JSON
    api/steps/                receives steps from the phone
    page.tsx                  home
    now/ projects/ experience/ blog/
  components/
    now/                      Now-page tiles (Spotify, steps, shared Tile)
    entry.tsx collapsible.tsx project/experience entries, "Read more"
  content/                    the site's words: timeline.ts (projects + roles), now, profile
  lib/                        spotify.ts, steps.ts, site config, dates, theme
scripts/spotify-auth.mjs      one-time Spotify login helper
```
