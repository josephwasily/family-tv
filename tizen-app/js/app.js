(function () {
  "use strict";

  var REMOTE_JSON_URL = "https://josephwasily.github.io/family-tv/msx/channels.json";
  var STORAGE_LAST_KEY = "familytv_last_idx";
  var STORAGE_CACHE_KEY = "familytv_channels_cache";

  var channels = (window.FAMILY_TV_FALLBACK || []).slice();
  var currentIdx = 0;
  var drawerOpen = false;
  var focusedIdx = 0;
  var bannerTimer = null;
  var digitBuffer = "";
  var digitTimer = null;
  var retryTimer = null;
  var retryCount = 0;
  var activeEngine = "none"; // "avplay" | "html5"

  var avPlayerObj = document.getElementById("av-player");
  var html5Video = document.getElementById("html5-player");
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

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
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
    var isEg = ch.group === "egyptian";
    bannerGroup.textContent = isEg ? "قنوات مصرية" : "قنوات مسيحية";
    if (isEg) {
      infoBanner.classList.add("egyptian");
    } else {
      infoBanner.classList.remove("egyptian");
    }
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
    var addedChr = false;
    var addedEg = false;

    for (var i = 0; i < channels.length; i++) {
      var ch = channels[i];
      if (ch.group !== "egyptian" && !addedChr) {
        addedChr = true;
        var h1 = document.createElement("div");
        h1.className = "section-hdr chr";
        h1.textContent = "✦ القنوات المسيحية";
        drawerList.appendChild(h1);
      } else if (ch.group === "egyptian" && !addedEg) {
        addedEg = true;
        var h2 = document.createElement("div");
        h2.className = "section-hdr eg";
        h2.textContent = "✦ القنوات المصرية";
        drawerList.appendChild(h2);
      }

      var row = document.createElement("div");
      row.className = "ch-row" + (ch.group === "egyptian" ? " eg" : "") + (i === focusedIdx ? " selected" : "");
      row.setAttribute("data-idx", String(i));

      var num = document.createElement("div");
      num.className = "ch-num";
      num.textContent = pad2(i + 1);

      var nm = document.createElement("div");
      nm.className = "ch-name";
      nm.textContent = ch.name;

      row.appendChild(num);
      row.appendChild(nm);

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
      if (idx === focusedIdx) {
        rows[i].classList.add("selected");
      } else {
        rows[i].classList.remove("selected");
      }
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

  function stopPlayers() {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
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
    activeEngine = "none";
  }

  function hasAVPlay() {
    return typeof window.webapis !== "undefined" && webapis.avplay && typeof webapis.avplay.open === "function";
  }

  function playWithHTML5(ch, idx) {
    activeEngine = "html5";
    avPlayerObj.style.display = "none";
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
    avPlayerObj.style.display = "block";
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
            retryCount = 0;
            hideStatus();
          }
        },
        onstreamcompleted: function () {
          if (idx === currentIdx) handleStreamError(ch, idx);
        },
        onerror: function () {
          if (idx !== currentIdx) return;
          // Fallback directly to HTML5 video for fmp4 / tricky HTTPS streams
          stopPlayers();
          playWithHTML5(ch, idx);
        }
      });
      webapis.avplay.prepareAsync(
        function () {
          if (idx !== currentIdx) return;
          try {
            webapis.avplay.play();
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

    if (hasAVPlay()) {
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
      "ColorF0Red", "ColorF1Green", "MediaPlay", "MediaPause", "MediaStop",
      "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"
    ];
    for (var i = 0; i < keys.length; i++) {
      try {
        tizen.tvinputdevice.registerKey(keys[i]);
      } catch (e) {}
    }
  }

  function findFirstGroupIdx(group) {
    for (var i = 0; i < channels.length; i++) {
      if (channels[i].group === group) return i;
    }
    return 0;
  }

  function onKeyDown(e) {
    var code = e.keyCode;
    var key = e.key || "";

    // Digits 0-9 (keyCode 48-57)
    if (code >= 48 && code <= 57) {
      e.preventDefault();
      handleDigit(code - 48);
      return;
    }

    // Channel Up / Down (427 / 428)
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

    // Red -> first Christian Arabic (#1)
    if (code === 403 || key === "ColorF0Red") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      tuneChannel(findFirstGroupIdx("christian"));
      return;
    }

    // Green -> first Egyptian (#15)
    if (code === 404 || key === "ColorF1Green") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      tuneChannel(findFirstGroupIdx("egyptian"));
      return;
    }

    // Info (457)
    if (code === 457 || key === "Info") {
      e.preventDefault();
      showBanner(channels[currentIdx], currentIdx, 5000);
      return;
    }

    // Guide (458) or ChannelList (10073)
    if (code === 458 || code === 10073 || key === "Guide" || key === "ChannelList") {
      e.preventDefault();
      if (drawerOpen) closeDrawer();
      else openDrawer();
      return;
    }

    // Return / Back (10009 / 27)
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

    // Navigation inside open drawer
    if (drawerOpen) {
      if (code === 38) { // Up
        e.preventDefault();
        focusedIdx = (focusedIdx - 1 + channels.length) % channels.length;
        updateDrawerSelection();
      } else if (code === 40) { // Down
        e.preventDefault();
        focusedIdx = (focusedIdx + 1) % channels.length;
        updateDrawerSelection();
      } else if (code === 13) { // OK / Enter
        e.preventDefault();
        closeDrawer();
        tuneChannel(focusedIdx);
      } else if (code === 37 || code === 39) { // Left / Right closes drawer
        e.preventDefault();
        closeDrawer();
      }
      return;
    }

    // Navigation when watching live TV (drawer closed)
    if (code === 38) { // Up acts like CH+
      e.preventDefault();
      tuneChannel(currentIdx + 1);
    } else if (code === 40) { // Down acts like CH-
      e.preventDefault();
      tuneChannel(currentIdx - 1);
    } else if (code === 13 || code === 37 || code === 39) { // OK / Left / Right opens channel list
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
      if (action.indexOf("video:") !== 0) continue;
      var url = action.slice(6);
      var bg = String(it.background || "").toLowerCase();
      var grp = bg === "#1e3a2f" ? "egyptian" : "christian";
      parsed.push({
        name: it.playerLabel || it.titleFooter || it.title || ("Channel " + (i + 1)),
        url: url,
        logo: it.image || "",
        group: grp
      });
    }
    return parsed.length ? parsed : null;
  }

  function syncRemoteChannels() {
    // Load cached copy first if available
    try {
      var cached = localStorage.getItem(STORAGE_CACHE_KEY);
      if (cached) {
        var parsedCache = JSON.parse(cached);
        if (Array.isArray(parsedCache) && parsedCache.length) {
          channels = parsedCache;
        }
      }
    } catch (e) {}

    // Refresh silently from GitHub Pages so updates apply automatically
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
    document.addEventListener("keydown", onKeyDown);

    try {
      var saved = parseInt(localStorage.getItem(STORAGE_LAST_KEY), 10);
      if (!isNaN(saved) && saved >= 0 && saved < channels.length) {
        currentIdx = saved;
      }
    } catch (e) {}

    // Auto-start Live TV immediately!
    tuneChannel(currentIdx);
  }

  window.addEventListener("load", init);
})();
