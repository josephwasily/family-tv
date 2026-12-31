import json
import os
import re
import ssl
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CH_JSON = os.path.join(ROOT, "msx", "channels.json")
M3U_PATH = os.path.join(ROOT, "family_tv.m3u")
FB_PATH = os.path.join(ROOT, "tizen-app", "js", "channels_fallback.js")

YT_CHANNELS = [
    {
        "label": "مي سات • ME Sat",
        "handle": "@mesat",
        "after_contains": "ctv",
        "background": "#16324F",
    },
    {
        "label": "الكرازة • El Keraza TV",
        "handle": "@Al-kerazaTV",
        "after_contains": "almalakoot",
        "background": "#16324F",
    },
    {
        "label": "صدى البلد • Sada El Balad",
        "handle": "channel/UCJWuV-EkLmRrGZ4afwUBenw",
        "after_contains": "dmc دراما",
        "background": "#1E3A2F",
    },
    {
        "label": "MBC مصر كوميدي • MBC Masr Comedy",
        "handle": "@MBCMASRComedy",
        "after_contains": "mbc مصر دراما",
        "background": "#1E3A2F",
    },
]

# Auto-watch iptv-org master Egypt playlist for Sada El Balad, Panorama & MBC Masr Comedy whenever bots add a live stream
AUTO_WATCH_M3U = [
    ("MBC مصر كوميدي • MBC Masr Comedy",   "mbcmasrcomedy",       "mbc مصر دراما"),
    ("صدى البلد • Sada El Balad",          "sadaelbalad.eg",      "dmc دراما"),
    ("صدى البلد 2 • Sada El Balad 2",      "sadaelbalad2.eg",     "صدى البلد"),
    ("صدى البلد دراما • Sada Drama",       "sadaelbaladdrama.eg", "صدى البلد"),
    ("بانوراما فود • Panorama Food",       "pncfood.eg",          "cbc سفرة"),
    ("بانوراما دراما • Panorama Drama",    "pncdrama.eg",         "dmc دراما"),
    ("بانوراما فيلم • Panorama Film",      "pncfilm.eg",          "النيل دراما"),
]

ctx = ssl._create_unverified_context()

def fetch(url, timeout=12):
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
    })
    return urllib.request.urlopen(req, timeout=timeout, context=ctx).read().decode("utf-8", errors="replace")

def check_m3u8(url):
    try:
        body = fetch(url, timeout=8)
        return "#EXTM3U" in body
    except Exception:
        return False

def resolve_live_video_id(handle):
    path = handle if handle.startswith("channel/") else handle
    url = f"https://www.youtube.com/{path}/live"
    try:
        html = fetch(url, timeout=15)
    except Exception as e:
        print(f"WARN {handle}: {e}")
        return None
    if '"isLive":true' not in html and '"isLiveNow":true' not in html:
        print(f"INFO {handle}: not currently live")
        return None
    m = re.search(r'"videoId":"([A-Za-z0-9_-]{11})"', html)
    return m.group(1) if m else None

def upsert_channel(items, label, action, bg, after_contains):
    existing = next((it for it in items if it.get("playerLabel") == label), None)
    if existing:
        existing["action"] = action
        existing["background"] = bg
    else:
        idx = next((i + 1 for i, it in enumerate(items) if after_contains in it.get("playerLabel", "").lower()), len(items))
        items.insert(idx, {
            "title": str(idx + 1),
            "titleFooter": label,
            "playerLabel": label,
            "action": action,
            "background": bg,
        })

def main():
    data = json.load(open(CH_JSON, encoding="utf-8"))
    items = data.get("items", [])
    old_snapshot = json.dumps(items, ensure_ascii=False, sort_keys=True)

    # Ensure Kids group (Koogi TV & SAT-7 Kids) uses #2A244D background
    for it in items:
        lbl = it.get("playerLabel", "").lower()
        if "koogi" in lbl or "sat-7 kids" in lbl or "كوجي" in lbl or "كيدز" in lbl:
            it["background"] = "#2A244D"

    # 1. Refresh YouTube Live IDs
    for spec in YT_CHANNELS:
        vid = resolve_live_video_id(spec["handle"])
        if not vid:
            # If Sada El Balad is offline and currently stored as YT, leave untouched or skip
            continue
        embed_url = f"https://www.youtube.com/embed/{vid}?autoplay=1&rel=0&controls=0&playsinline=1&modestbranding=1"
        print(f"LIVE YT {spec['label']} -> {vid}")
        upsert_channel(items, spec["label"], f"link:{embed_url}", spec["background"], spec["after_contains"])

    # 2. Auto-check iptv-org master Egypt playlist for Sada El Balad & Panorama HLS streams
    try:
        eg_txt = fetch("https://iptv-org.github.io/iptv/countries/eg.m3u", timeout=12)
        eg_lines = eg_txt.splitlines()
        for label, tvg_key, after_kw in AUTO_WATCH_M3U:
            for i, line in enumerate(eg_lines):
                if line.startswith("#EXTINF") and tvg_key in line.lower():
                    stream_url = eg_lines[i + 1].strip() if i + 1 < len(eg_lines) else ""
                    if stream_url.startswith("http") and check_m3u8(stream_url):
                        print(f"LIVE HLS {label} -> {stream_url}")
                        upsert_channel(items, label, f"video:{stream_url}", "#1E3A2F", after_kw)
                        break
    except Exception as e:
        print(f"WARN iptv-org eg.m3u fetch failed: {e}")

    # Keep Kids (#2A244D) at the very end and renumber 1..N
    non_kids = [it for it in items if str(it.get("background", "")).lower() != "#2a244d"]
    kids = [it for it in items if str(it.get("background", "")).lower() == "#2a244d"]
    items = non_kids + kids
    for idx, it in enumerate(items, 1):
        it["title"] = str(idx)

    new_snapshot = json.dumps(items, ensure_ascii=False, sort_keys=True)
    if old_snapshot == new_snapshot:
        print("No changes needed.")
        return

    data["items"] = items
    with open(CH_JSON, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)

    # Rebuild fallback JS (HLS + YT) and M3U (HLS only)
    fb = []
    m3u_lines = ["#EXTM3U"]
    m3u_num = 1
    for it in items:
        action = str(it.get("action", ""))
        bg = str(it.get("background", "")).lower()
        grp = "egyptian" if bg == "#1e3a2f" else ("kids" if bg == "#2a244d" else "christian")
        nm = it.get("playerLabel", "")
        logo = it.get("image", "")
        if action.startswith("video:"):
            u = action[6:]
            fb.append({"name": nm, "url": u, "logo": logo, "group": grp, "type": "hls"})
            gtitle = "Egyptian" if grp == "egyptian" else ("Kids" if grp == "kids" else "Christian Arabic")
            la = f' tvg-logo="{logo}"' if logo else ""
            m3u_lines.append(f'#EXTINF:-1 tvg-chno="{m3u_num}"{la} group-title="{gtitle}",{nm}')
            m3u_lines.append(u)
            m3u_num += 1
        elif action.startswith("link:") and "youtube.com/embed/" in action:
            fb.append({"name": nm, "url": action[5:], "logo": logo, "group": grp, "type": "youtube"})

    with open(FB_PATH, "w", encoding="utf-8") as f:
        f.write("window.FAMILY_TV_FALLBACK = ")
        json.dump(fb, f, indent=2, ensure_ascii=False)
        f.write(";\n")

    with open(M3U_PATH, "w", encoding="utf-8") as f:
        f.write("\n".join(m3u_lines) + "\n")

    print(f"Updated {len(items)} channels ({len(fb)} in TV app, {m3u_num - 1} HLS in M3U).")

if __name__ == "__main__":
    main()
