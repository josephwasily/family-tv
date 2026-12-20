# Family TV (Samsung Tizen App + Media Station X Portal)

Senior-friendly Live‑TV-style app for Samsung Smart TV (`UA50CU7000UXEG`, Tizen 9.0) with **40 live-verified free-to-air channels** — Arabic Christian channels first (grouped by denomination), then Egyptian & cooking channels, then Kids at the end.

**Live Portal / Auto-Sync Feed:** `https://josephwasily.github.io/family-tv/msx/channels.json`  
**Packaged App:** `FamilyTV.wgt` (App ID: `FmlyTV0001.FamilyTV`)

---

## Repository Structure

| Path | Purpose |
| :--- | :--- |
| `tizen-app/` | Native Samsung Tizen Web App source (`config.xml`, `index.html`, `icon.png`, `css/style.css`, `js/app.js`, `js/channels_fallback.js`) |
| `FamilyTV.wgt` | Packaged unsigned widget (ready for **Apps2Samsung** to sign & install onto the TV) |
| `msx/channels.json` | **Master channel list** — auto-synced by both the native `Family TV` app and Media Station X |
| `msx/start.json` | Media Station X entry point (`josephwasily.github.io/family-tv/msx/start.json`) |
| `family_tv.m3u` | HLS-only M3U playlist (compatible with VLC / OttPlayer) |
| `scripts/refresh_youtube.py` | Updates live YouTube video IDs (`ME Sat`, `El Keraza TV`, `Sada El Balad`) and watches `iptv-org` `eg.m3u` for `Sada El Balad` & `Panorama` |
| `.github/workflows/refresh-youtube.yml` | Free GitHub Actions cron running every **2 hours** (zero PC needed) |

---

## Current Channel Order (40 Channels)
- **`1`–`6` Alkarma series:** Alkarma Family, ME, ME2 (Talmaza), Praise, NA, Youth
- **`7`–`10` Core Christian Arabic:** Almalakoot Sat, SAT-7 Arabic, El Keraza TV *(YT)*, Al Horreya TV
- **`11`–`15` Evangelical:** Almagd TV, Al Hayat TV, Miracle Channel, Elbeshara GTV, LoveWorld Arabic
- **`16`–`20` Orthodox / Coptic:** Aghapy TV, CTV Egypt, ME Sat *(YT)*, Logos TV, CYC
- **`21`–`24` Catholic:** Noursat, Nour Al Koddass, Nour Al Sharq, Charity TV
- **`25`–`38` Egyptian & Cooking:** MBC Masr 1/2/Drama, CBC / Drama / Sofra, Fatafeat, Jordan Kitchen, DMC / Drama, Nile Drama, Al Qahera News, Extra News, Extra Live
- **`39`–`40` Kids:** Koogi TV, SAT-7 Kids

*(Note: `Sada El Balad` 1/2/Drama and `Panorama` Drama/Drama 2/Film/Food currently have no working free public `.m3u8` streams; the 2-hour GitHub Action automatically adds them if one goes live. On Nilesat satellite they are already available at `11823 V` and `12051 V`.)*

---

## Remote Controls Inside `Family TV`
- **`CH+` / `CH−`** *(or `▲` / `▼`)* — change channel (loops seamlessly through all 40)
- **`0`–`9`** — jump directly to a channel number
- **`OK` / `Guide` / `CH List` / `◀` / `▶`** — open/close the Arabic channel list drawer
- **`Red`** — jump to `#1` (Christian Arabic)
- **`Green`** — jump to first Egyptian channel (`#25`)
- **`Yellow`** — jump to Kids (`#39`)
- **`Info`** — show channel info banner
- **`Back`** — close drawer, or exit app

---

## How to Edit Channels in the Future (No Reinstall Needed!)

`Family TV` automatically downloads **`msx/channels.json`** from GitHub Pages every time it opens.

1. Edit **`msx/channels.json`** directly on GitHub (or locally and `git push`):
   - **HLS stream (`.m3u8`):**
     ```json
     {
       "title": "41",
       "titleFooter": "اسم القناة • Channel Name",
       "playerLabel": "اسم القناة • Channel Name",
       "action": "video:https://example.com/live/playlist.m3u8",
       "background": "#1E3A2F"
     }
     ```
   - **YouTube Live embed:**
     ```json
     {
       "title": "41",
       "titleFooter": "اسم القناة • Channel Name",
       "playerLabel": "اسم القناة • Channel Name",
       "action": "link:https://www.youtube.com/embed/VIDEO_ID?autoplay=1&rel=0&controls=0&playsinline=1&modestbranding=1",
       "background": "#1E3A2F"
     }
     ```
   - **Group colors (`background`):**
     - `#16324F` → Christian Arabic
     - `#1E3A2F` → Egyptian / Cooking
     - `#2A244D` → Kids
2. Reorder items in the `"items"` array and update `"title"` numbers (`"1"`, `"2"`, …).
3. Commit & push to `main`. Wait ~1 minute for GitHub Pages to deploy, then reopen **Family TV** on the TV.

*(To trigger the YouTube/iptv-org refresher manually anytime: GitHub → **Actions** → **Refresh YouTube Live Channels** → **Run workflow**.)*

---

## How to Edit the App Code & Reinstall `FamilyTV.wgt`

Only needed if you modify files inside `tizen-app/` (UI, colors, remote keys, player logic).

1. Edit files under `tizen-app/`.
2. Repack `FamilyTV.wgt` (zip the **contents** of `tizen-app/` at the archive root, not inside a subfolder):
   ```powershell
   python -c "import os, zipfile; r='tizen-app'; z=zipfile.ZipFile('FamilyTV.wgt','w',zipfile.ZIP_DEFLATED); [z.write(os.path.join(d,f), os.path.relpath(os.path.join(d,f),r).replace('\\\\','/')) for d,_,fs in os.walk(r) for f in sorted(fs)]; z.close()"
   ```
3. Ensure **Developer Mode** is **ON** on the TV (Apps → App Settings → type `12345` → ON, Host PC IP = your PC's IP on the **same Wi‑Fi band** as the TV).
4. Open **Apps2Samsung** on Windows → select your TV → choose **`FamilyTV.wgt`** → **Install**.

---

## First-Time TV Convenience Setup
- **Pin shortcut:** Home → Apps → highlight **Family TV** → hold **OK** → **Add to Home** → move to slot `#1`.
- **Open automatically on power-on:** Settings → All Settings → Advanced Features *(or General & Privacy)* → **Start Screen Options** → **`Autorun Last App` = ON**, **`Start with Smart Hub Home` = OFF**, **`Autorun Samsung TV Plus` = OFF**.
- **Keep Developer Mode ON** so Samsung does not disable the sideloaded `Family TV` app.
- *(Optional fallback without sideloading)*: Install **Media Station X** from Samsung Apps → Settings → Start Parameter → Setup → `josephwasily.github.io/family-tv/msx/start.json`.
