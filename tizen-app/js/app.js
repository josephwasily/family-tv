(function () {
  "use strict";

  var REMOTE_JSON_URL = "https://josephwasily.github.io/family-tv/msx/channels.json";
  var STORAGE_LAST_KEY = "familytv_last_idx";
  var STORAGE_CACHE_KEY = "familytv_channels_cache";
  var STORAGE_VER_KEY = "familytv_cache_ver";
  var CACHE_VERSION = "2";

  var channels = (window.FAMILY_TV_FALLBACK || []).slice();
  var currentIdx = 0;
  var drawerOpen = false;
  var focusedIdx = 0;
  var bannerTimer = null;
  var digitBuffer = "";
  var digitTimer = null;
  var retryTimer = null;
  var watchdogTimer = null;
  var retryCount = 0;
  var activeEngine = "none"; // "avplay" | "html5" | "youtube"

  var avPlayerObj = document.getElementById("av-player");
  var html5Video = document.getElementById("html5-player");
  var ytPlayer = document.getElementById("yt-player");
  var ytShield = document.getElementById("yt-shield");
  var statusOverlay = document.getElementById("status-overlay");
  var statusSpinner = document.getElementById("status-spinner");
  var statusTitle = document.getElementById("status-title");
  var statusSub = document.getElementById("status-sub");
  var digitBox = document.getElementById("digit-box");
  var digitValue = document.getElementById("digit-value");
  var infoBanner = document.getElementById("info-banner");
  var bannerNum = document.getElementById("banner-num");
  var bannerGroup = document.getElementById("banner-group");
  var bannerName = document.getElementById("banner-name");
  var drawer = document.getElementById("channel-drawer");
  var drawerList = document.getElementById("drawer-list");
  var chipRed = document.getElementById("chip-red");
  var chipGreen = document.getElementById("chip-green");
  var chipYellow = document.getElementById("chip-yellow");

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function groupLabel(group) {
    if (group === "egyptian") return "قنوات مصرية";
    if (group === "kids") return "قنوات الأطفال";
    return "قنوات مسيحية";
  }

  function findFirstGroupIdx(group) {
    for (var i = 0; i < channels.length; i++) {
      if (channels[i].group === group) return i;
    }
    return 0;
  }

  function updateFooterChips() {
    var cIdx = findFirstGroupIdx("christian");
    var eIdx = findFirstGroupIdx("egyptian");
    var kIdx = findFirstGroupIdx("kids");
    if (chipRed) chipRed.textContent = "أحمر: مسيحي " + (cIdx + 1);
    if (chipGreen) chipGreen.textContent = "أخضر: مصري " + (eIdx + 1);
    if (chipYellow) chipYellow.textContent = "أصفر: أطفال " + (kIdx + 1);
  }

  function showStatus(title, sub, spinning) {
    statusTitle.textContent = title || "";
    statusSub.textContent = sub || "";
    statusSpinner.style.display = spinning ? "block" : "none";
    statusOverlay.classList.remove("hidden");
  }

  function hideStatus() {
    statusOverlay.classList.add("hidden");
  }

  function showBanner(ch, idx, durationMs) {
    if (!ch) return;
    bannerNum.textContent = pad2(idx + 1);
    bannerName.textContent = ch.name;
    bannerGroup.textContent = groupLabel(ch.group);
    infoBanner.classList.remove("egyptian", "kids");
    if (ch.group === "egyptian") infoBanner.classList.add("egyptian");
    else if (ch.group === "kids") infoBanner.classList.add("kids");
    infoBanner.classList.remove("hidden");
    if (bannerTimer) clearTimeout(bannerTimer);
    if (durationMs !== 0) {
      bannerTimer = setTimeout(function () {
        infoBanner.classList.add("hidden");
      }, durationMs || 4000);
    }
  }

  function renderDrawer() {
    drawerList.innerHTML = "";
    var lastGroup = "";
    updateFooterChips();

    for (var i = 0; i < channels.length; i++) {
      var ch = channels[i];
      var grp = ch.group || "christian";
      if (grp !== lastGroup) {
        lastGroup = grp;
        var hdr = document.createElement("div");
        hdr.className = "section-hdr " + grp;
        hdr.textContent = "✦ " + groupLabel(grp);
        drawerList.appendChild(hdr);
      }

      var row = document.createElement("div");
      row.className = "ch-row " + grp + (i === focusedIdx ? " selected" : "");
      row.setAttribute("data-idx", String(i));

      var num = document.createElement("div");
      num.className = "ch-num";
      num.textContent = pad2(i + 1);

      var nm = document.createElement("div");
      nm.className = "ch-name";
      nm.textContent = ch.name;

      row.appendChild(num);
      row.appendChild(nm);

      if (ch.type === "youtube") {
        var tag = document.createElement("div");
        tag.className = "ch-tag";
        tag.textContent = "YT";
        row.appendChild(tag);
      }

      if (i === currentIdx) {
        var pl = document.createElement("div");
        pl.className = "ch-playing";
        pl.textContent = "● تعمل";
        row.appendChild(pl);
      }

      row.onclick = (function (index) {
        return function () {
          closeDrawer();
          tuneChannel(index);
        };
      })(i);

      drawerList.appendChild(row);
    }
    scrollSelectedIntoView();
  }

  function updateDrawerSelection() {
    var rows = drawerList.querySelectorAll(".ch-row");
    for (var i = 0; i < rows.length; i++) {
      var idx = parseInt(rows[i].getAttribute("data-idx"), 10);
      if (idx === focusedIdx) rows[i].classList.add("selected");
      else rows[i].classList.remove("selected");
    }
    scrollSelectedIntoView();
  }

  function scrollSelectedIntoView() {
    var sel = drawerList.querySelector(".ch-row.selected");
    if (sel) {
      var top = sel.offsetTop;
      var h = sel.offsetHeight;
      var viewTop = drawerList.scrollTop;
      var viewH = drawerList.clientHeight;
      if (top < viewTop + 20) {
        drawerList.scrollTop = Math.max(0, top - 20);
      } else if (top + h > viewTop + viewH - 20) {
        drawerList.scrollTop = top + h - viewH + 20;
      }
    }
  }

  function openDrawer() {
    drawerOpen = true;
    focusedIdx = currentIdx;
    renderDrawer();
    drawer.classList.remove("hidden");
  }

  function closeDrawer() {
    drawerOpen = false;
    drawer.classList.add("hidden");
  }

  function clearTimers() {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  }

  function stopPlayers() {
    clearTimers();
    if (activeEngine === "avplay") {
      try {
        var st = webapis.avplay.getState();
        if (st === "PLAYING" || st === "PAUSED" || st === "READY") {
          webapis.avplay.stop();
        }
        webapis.avplay.close();
      } catch (e) {}
    }
    try {
      html5Video.pause();
      html5Video.removeAttribute("src");
      html5Video.load();
      html5Video.style.display = "none";
    } catch (e) {}
    try {
      ytPlayer.style.display = "none";
      ytPlayer.src = "about:blank";
      ytShield.classList.add("hidden");
    } catch (e) {}
    activeEngine = "none";
  }

  function hasAVPlay() {
    return typeof window.webapis !== "undefined" && webapis.avplay && typeof webapis.avplay.open === "function";
  }

  function extractYouTubeEmbed(ch) {
    if (ch.type === "youtube" && ch.url.indexOf("youtube.com/embed/") !== -1) {
      return ch.url;
    }
    var u = String(ch.url || "");
    if (u.indexOf("youtube.com/embed/") !== -1) {
      return u;
    }
    var m = u.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    if (m) {
      return "https://www.youtube.com/embed/" + m[1] + "?autoplay=1&rel=0&controls=0&playsinline=1&modestbranding=1";
    }
    return null;
  }

  function playWithYouTube(ch, idx, embedUrl) {
    activeEngine = "youtube";
    avPlayerObj.style.display = "none";
    html5Video.style.display = "none";
    ytPlayer.style.display = "block";
    ytShield.classList.remove("hidden");
    ytPlayer.onload = function () {
      if (idx !== currentIdx) return;
      hideStatus();
      try { window.focus(); } catch (e) {}
    };
    ytPlayer.src = embedUrl;
    // Safety hide spinner after 3.5s
    setTimeout(function () {
      if (idx === currentIdx && activeEngine === "youtube") hideStatus();
    }, 3500);
  }

  function playWithHTML5(ch, idx) {
    activeEngine = "html5";
    avPlayerObj.style.display = "none";
    ytPlayer.style.display = "none";
    ytShield.classList.add("hidden");
    html5Video.style.display = "block";
    html5Video.src = ch.url;
    html5Video.onplaying = function () {
      if (idx !== currentIdx) return;
      retryCount = 0;
      hideStatus();
    };
    html5Video.onerror = function () {
      if (idx !== currentIdx) return;
      handleStreamError(ch, idx);
    };
    var p = html5Video.play();
    if (p && typeof p.catch === "function") {
      p.catch(function () {
        if (idx === currentIdx) handleStreamError(ch, idx);
      });
    }
  }

  function handleStreamError(ch, idx) {
    if (idx !== currentIdx) return;
    if (retryCount < 1) {
      retryCount += 1;
      showStatus("جاري إعادة الاتصال...", ch.name, true);
      retryTimer = setTimeout(function () {
        if (idx === currentIdx) {
          stopPlayers();
          playWithHTML5(ch, idx);
        }
      }, 1500);
    } else {
      showStatus("القناة غير متاحة حالياً", "اضغط CH▲ أو OK لاختيار قناة أخرى", false);
    }
  }

  function playWithAVPlay(ch, idx) {
    activeEngine = "avplay";
    html5Video.style.display = "none";
    ytPlayer.style.display = "none";
    ytShield.classList.add("hidden");
    avPlayerObj.style.display = "block";
    // Watchdog: if AVPlay hangs on cold start without firing error, fallback to HTML5
    if (watchdogTimer) clearTimeout(watchdogTimer);
    watchdogTimer = setTimeout(function () {
      if (idx === currentIdx && activeEngine === "avplay") {
        try {
          if (webapis.avplay.getState() === "PLAYING") return;
        } catch (e) {}
        stopPlayers();
        playWithHTML5(ch, idx);
      }
    }, 9000);
    try {
      webapis.avplay.open(ch.url);
      webapis.avplay.setDisplayRect(0, 0, 1920, 1080);
      try {
        webapis.avplay.setDisplayMethod("PLAYER_DISPLAY_MODE_FULL_SCREEN");
      } catch (e) {}
      webapis.avplay.setListener({
        onbufferingstart: function () {
          if (idx === currentIdx) showStatus("جاري التحميل...", ch.name, true);
        },
        onbufferingcomplete: function () {
          if (idx === currentIdx) {
            if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
            retryCount = 0;
            hideStatus();
          }
        },
        onstreamcompleted: function () {
          if (idx === currentIdx) handleStreamError(ch, idx);
        },
        onerror: function () {
          if (idx !== currentIdx) return;
          stopPlayers();
          playWithHTML5(ch, idx);
        }
      });
      webapis.avplay.prepareAsync(
        function () {
          if (idx !== currentIdx) return;
          try {
            webapis.avplay.play();
            if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
            retryCount = 0;
            hideStatus();
          } catch (e) {
            stopPlayers();
            playWithHTML5(ch, idx);
          }
        },
        function () {
          if (idx !== currentIdx) return;
          stopPlayers();
          playWithHTML5(ch, idx);
        }
      );
    } catch (e) {
      stopPlayers();
      playWithHTML5(ch, idx);
    }
  }

  function tuneChannel(idx) {
    if (!channels.length) return;
    if (idx < 0) idx = channels.length - 1;
    if (idx >= channels.length) idx = 0;
    currentIdx = idx;
    retryCount = 0;
    try {
      localStorage.setItem(STORAGE_LAST_KEY, String(currentIdx));
    } catch (e) {}

    var ch = channels[currentIdx];
    stopPlayers();
    showStatus("جاري التحميل...", pad2(currentIdx + 1) + " • " + ch.name, true);
    showBanner(ch, currentIdx, 4200);

    var ytEmbed = extractYouTubeEmbed(ch);
    if (ytEmbed) {
      playWithYouTube(ch, currentIdx, ytEmbed);
    } else if (hasAVPlay()) {
      playWithAVPlay(ch, currentIdx);
    } else {
      playWithHTML5(ch, currentIdx);
    }
  }

  function handleDigit(d) {
    if (drawerOpen) closeDrawer();
    if (digitBuffer.length >= 2) digitBuffer = "";
    digitBuffer += String(d);
    digitValue.textContent = digitBuffer;
    digitBox.classList.remove("hidden");

    if (digitTimer) clearTimeout(digitTimer);
    digitTimer = setTimeout(function () {
      var target = parseInt(digitBuffer, 10) - 1;
      digitBuffer = "";
      digitBox.classList.add("hidden");
      if (!isNaN(target) && target >= 0 && target < channels.length) {
        tuneChannel(target);
      }
    }, 1100);
  }

  function registerKeys() {
    if (typeof window.tizen === "undefined" || !tizen.tvinputdevice) return;
    var keys = [
      "ChannelUp", "ChannelDown", "ChannelList", "Guide", "Info",
      "ColorF0Red", "ColorF1Green", "ColorF2Yellow",
      "MediaPlay", "MediaPause", "MediaStop",
      "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"
    ];
    for (var i = 0; i < keys.length; i++) {
      try {
        tizen.tvinputdevice.registerKey(keys[i]);
      } catch (e) {}
    }
  }

  function onKeyDown(e) {
    var code = e.keyCode;
    var key = e.key || "";

    if (code >= 48 && code <= 57) {
      e.preventDefault();
      handleDigit(code - 48);
      return;
    }

    if (code === 427 || key === "ChannelUp") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      tuneChannel(currentIdx + 1);
      return;
    }
    if (code === 428 || key === "ChannelDown") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      tuneChannel(currentIdx - 1);
      return;
    }

    if (code === 403 || key === "ColorF0Red") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      tuneChannel(findFirstGroupIdx("christian"));
      return;
    }
    if (code === 404 || key === "ColorF1Green") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      tuneChannel(findFirstGroupIdx("egyptian"));
      return;
    }
    if (code === 405 || key === "ColorF2Yellow") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      tuneChannel(findFirstGroupIdx("kids"));
      return;
    }

    if (code === 457 || key === "Info") {
      e.preventDefault();
      showBanner(channels[currentIdx], currentIdx, 5000);
      return;
    }

    if (code === 458 || code === 10073 || key === "Guide" || key === "ChannelList") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      else openDrawer();
      return;
    }

    if (code === 10009 || code === 27 || key === "Escape" || key === "GoBack") {
      e.preventDefault();
      if (drawerOpen) {
        closeDrawer();
      } else {
        stopPlayers();
        try {
          tizen.application.getCurrentApplication().exit();
        } catch (err) {}
      }
      return;
    }

    if (drawerOpen) {
      if (code === 38) {
        e.preventDefault();
        focusedIdx = (focusedIdx - 1 + channels.length) % channels.length;
        updateDrawerSelection();
      } else if (code === 40) {
        e.preventDefault();
        focusedIdx = (focusedIdx + 1) % channels.length;
        updateDrawerSelection();
      } else if (code === 13) {
        e.preventDefault();
        closeDrawer();
        tuneChannel(focusedIdx);
      } else if (code === 37 || code === 39) {
        e.preventDefault();
        closeDrawer();
      }
      return;
    }

    if (code === 38) {
      e.preventDefault();
      tuneChannel(currentIdx + 1);
    } else if (code === 40) {
      e.preventDefault();
      tuneChannel(currentIdx - 1);
    } else if (code === 13 || code === 37 || code === 39) {
      e.preventDefault();
      openDrawer();
    }
  }

  function parseMSXItems(json) {
    if (!json || !Array.isArray(json.items)) return null;
    var parsed = [];
    for (var i = 0; i < json.items.length; i++) {
      var it = json.items[i];
      var action = String(it.action || "");
      var type = "hls";
      var url = "";
      if (action.indexOf("video:") === 0) {
        url = action.slice(6);
      } else if (action.indexOf("link:") === 0 && action.indexOf("youtube.com/embed/") !== -1) {
        type = "youtube";
        url = action.slice(5);
      } else {
        continue;
      }
      var bg = String(it.background || "").toLowerCase();
      var grp = "christian";
      if (bg === "#1e3a2f") grp = "egyptian";
      else if (bg === "#2a244d") grp = "kids";
      parsed.push({
        name: it.playerLabel || it.titleFooter || it.title || ("Channel " + (i + 1)),
        url: url,
        logo: it.image || "",
        group: grp,
        type: type
      });
    }
    return parsed.length ? parsed : null;
  }

  function syncRemoteChannels() {
    try {
      if (localStorage.getItem(STORAGE_VER_KEY) !== CACHE_VERSION) {
        localStorage.removeItem(STORAGE_CACHE_KEY);
        localStorage.setItem(STORAGE_VER_KEY, CACHE_VERSION);
      }
      var cached = localStorage.getItem(STORAGE_CACHE_KEY);
      if (cached) {
        var parsedCache = JSON.parse(cached);
        if (Array.isArray(parsedCache) && parsedCache.length) {
          channels = parsedCache;
        }
      }
    } catch (e) {}

    var xhr = new XMLHttpRequest();
    xhr.open("GET", REMOTE_JSON_URL + "?t=" + Date.now(), true);
    xhr.timeout = 8000;
    xhr.onload = function () {
      if (xhr.status === 200) {
        try {
          var fresh = parseMSXItems(JSON.parse(xhr.responseText));
          if (fresh) {
            channels = fresh;
            try {
              localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(fresh));
            } catch (e) {}
            updateFooterChips();
            if (drawerOpen) renderDrawer();
          }
        } catch (e) {}
      }
    };
    try {
      xhr.send();
    } catch (e) {}
  }

  function init() {
    registerKeys();
    syncRemoteChannels();
    updateFooterChips();
    document.addEventListener("keydown", onKeyDown);

    try {
      var saved = parseInt(localStorage.getItem(STORAGE_LAST_KEY), 10);
      if (!isNaN(saved) && saved >= 0 && saved < channels.length) {
        currentIdx = saved;
      } else {
        currentIdx = 0;
      }
    } catch (e) {
      currentIdx = 0;
    }

    // Show loading card immediately and let AVPlay surface initialize cleanly (prevents black screen on cold boot)
    if (channels[currentIdx]) {
      showStatus("جاري التشغيل...", pad2(currentIdx + 1) + " • " + channels[currentIdx].name, true);
      showBanner(channels[currentIdx], currentIdx, 5000);
    }
    setTimeout(function () {
      tuneChannel(currentIdx);
    }, 450);

    // Resume live video cleanly when returning from Home / standby (Instant On)
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        stopPlayers();
      } else {
        setTimeout(function () {
          tuneChannel(currentIdx);
        }, 400);
      }
    });
  }

  window.addEventListener("load", init);
})();
