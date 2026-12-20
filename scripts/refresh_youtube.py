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
        "group": "christian",
        "background": "#16324F",
    },
    {
        "label": "الكرازة • El Keraza TV",
        "handle": "@Al-kerazaTV",
        "after_contains": "almalakoot",
        "group": "christian",
        "background": "#16324F",
    },
]

ctx = ssl._create_unverified_context()

def resolve_live_video_id(handle):
    url = f"https://www.youtube.com/{handle}/live"
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
    })
    try:
        html = urllib.request.urlopen(req, timeout=15, context=ctx).read().decode("utf-8", errors="replace")
    except Exception as e:
        print(f"WARN {handle}: {e}")
        return None
    if '"isLive":true' not in html and '"isLiveNow":true' not in html:
        print(f"INFO {handle}: not currently live")
        return None
    m = re.search(r'"videoId":"([A-Za-z0-9_-]{11})"', html)
    return m.group(1) if m else None

def main():
    data = json.load(open(CH_JSON, encoding="utf-8"))
    items = data.get("items", [])
    old_snapshot = json.dumps(items, ensure_ascii=False, sort_keys=True)

    # Ensure Kids group (Koogi TV & SAT-7 Kids) uses #2A244D background
    for it in items:
        lbl = it.get("playerLabel", "").lower()
        if "koogi" in lbl or "sat-7 kids" in lbl or "كوجي" in lbl or "كيدز" in lbl:
            it["background"] = "#2A244D"

    # Update or insert YouTube Live channels
    for spec in YT_CHANNELS:
        vid = resolve_live_video_id(spec["handle"])
        if not vid:
            continue
        embed_url = f"https://www.youtube.com/embed/{vid}?autoplay=1&rel=0&controls=0&playsinline=1&modestbranding=1"
        action = f"link:{embed_url}"
        print(f"LIVE {spec['label']} ({spec['handle']}) -> {vid}")

        existing = next((it for it in items if it.get("playerLabel") == spec["label"]), None)
        if existing:
            existing["action"] = action
            existing["background"] = spec["background"]
        else:
            idx = next((i + 1 for i, it in enumerate(items) if spec["after_contains"] in it.get("playerLabel", "").lower()), len(items))
            items.insert(idx, {
                "title": str(idx + 1),
                "titleFooter": spec["label"],
                "playerLabel": spec["label"],
                "action": action,
                "background": spec["background"],
            })

    # Re-sort Kids (#2A244D) to the very end and renumber 1..N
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

    # Rebuild fallback JS (includes both HLS + YouTube!) & M3U (HLS only)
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
            u = action[5:]
            fb.append({"name": nm, "url": u, "logo": logo, "group": grp, "type": "youtube"})

    with open(FB_PATH, "w", encoding="utf-8") as f:
        f.write("window.FAMILY_TV_FALLBACK = ")
        json.dump(fb, f, indent=2, ensure_ascii=False)
        f.write(";\n")

    with open(M3U_PATH, "w", encoding="utf-8") as f:
        f.write("\n".join(m3u_lines) + "\n")

    print(f"Updated {len(items)} channels ({len(fb)} in TV app, {m3u_num - 1} HLS in M3U).")

if __name__ == "__main__":
    main()
