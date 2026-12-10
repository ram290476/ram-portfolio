/* Site analytics: Cloudflare Web Analytics and Microsoft Clarity.
   Both are off until config.js sets their public IDs:
     cfBeaconToken     Cloudflare Web Analytics site token (page views, referrers,
                       countries; no cookies)
     clarityProjectId  Microsoft Clarity project ID (heatmaps, scroll depth,
                       session recordings; sets cookies)
   Clarity is skipped for visitors whose browser sends Global Privacy Control or
   Do Not Track. Nothing loads on localhost, so the local tests never call out.
   The chat panel and the booking form carry data-clarity-mask="True" in
   index.html, so their text is masked in recordings. Custom Clarity events
   carry only link types, never typed text. */
(function () {
  var settings = window.PORTFOLIO || {};
  var cfToken = String(settings.cfBeaconToken || "").trim();
  var clarityId = String(settings.clarityProjectId || "").trim();

  var host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "") return;

  var nav = window.navigator || {};
  var optedOut = nav.globalPrivacyControl === true || nav.doNotTrack === "1" || window.doNotTrack === "1";
  var cfOn = false;

  if (/^[A-Za-z0-9]{16,64}$/.test(cfToken)) {
    var beacon = document.createElement("script");
    beacon.defer = true;
    beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
    beacon.setAttribute("data-cf-beacon", JSON.stringify({ token: cfToken }));
    document.head.appendChild(beacon);
    cfOn = true;
  }

  var clarityOn = false;
  if (!optedOut && /^[a-z0-9]{6,20}$/i.test(clarityId)) {
    window.clarity = window.clarity || function () {
      (window.clarity.q = window.clarity.q || []).push(arguments);
    };
    var tag = document.createElement("script");
    tag.async = true;
    tag.src = "https://www.clarity.ms/tag/" + encodeURIComponent(clarityId);
    document.head.appendChild(tag);
    clarityOn = true;
  }

  var clarityListed = /^[a-z0-9]{6,20}$/i.test(clarityId);
  function reveal(selector) {
    var el = document.querySelector(selector);
    if (el) el.hidden = false;
  }
  if (cfOn || clarityListed) {
    reveal("[data-analytics-note]");
    if (cfOn) reveal("[data-analytics-cf]");
    if (clarityListed) reveal("[data-analytics-clarity]");
  }
  if (!clarityOn) return;

  function track(name) {
    try { window.clarity("event", name); } catch (e) {}
  }

  function linkMethod(link) {
    var href = link.getAttribute("href") || "";
    if (/^mailto:/i.test(href)) return "email";
    if (/cal\.com\//i.test(href)) return "book_call";
    if (/linkedin\.com\//i.test(href)) return "linkedin";
    if (/github\.com\//i.test(href)) return "github";
    if (/\.pdf$/i.test(href)) return /resume/i.test(href) ? "resume_download" : "overview_download";
    if (/\.pptx$/i.test(href)) return "deck_download";
    return "other";
  }

  // Clarity events make recordings filterable, for example "sessions that booked a call".
  document.addEventListener("click", function (event) {
    var target = event.target;
    if (!target || typeof target.closest !== "function") return;
    if (target.closest("[data-chat-open]")) { track("chat_open"); return; }
    if (target.closest("[data-slides-open]")) { track("slides_open"); return; }
    var link = target.closest("#contact a[href]");
    if (link) track("contact_" + linkMethod(link));
  }, true);
})();
