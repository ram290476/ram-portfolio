/* Google Analytics 4 for the portfolio.
   Loads only when config.js sets window.PORTFOLIO.gaMeasurementId to a GA4
   Measurement ID such as "G-ABC123XYZ". With an empty ID nothing loads.
   Visitors whose browser sends Global Privacy Control or Do Not Track are not
   counted, and the local test server (localhost) never loads the tag.
   Events carry only section ids and link types. Chat questions, booking form
   fields, and other typed text are never sent. */
(function () {
  var settings = window.PORTFOLIO || {};
  var id = String(settings.gaMeasurementId || "").trim();
  if (!/^G-[A-Z0-9]{4,}$/.test(id)) return;

  var nav = window.navigator || {};
  if (nav.globalPrivacyControl === true) return;
  if (nav.doNotTrack === "1" || window.doNotTrack === "1") return;
  var host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "") return;

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag("js", new Date());
  gtag("config", id, { anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false });

  var script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
  document.head.appendChild(script);

  var note = document.querySelector("[data-analytics-note]");
  if (note) note.hidden = false;

  function track(name, params) {
    try { gtag("event", name, params || {}); } catch (e) {}
  }

  // Which sections people actually read: one event per section per visit.
  if ("IntersectionObserver" in window) {
    var seen = {};
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var sectionId = entry.target.id;
        if (!entry.isIntersecting || seen[sectionId]) return;
        seen[sectionId] = true;
        observer.unobserve(entry.target);
        track("section_view", { section_id: sectionId });
      });
    }, { threshold: 0.4 });
    document.querySelectorAll("main section[id]").forEach(function (section) {
      observer.observe(section);
    });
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

  document.addEventListener("click", function (event) {
    var target = event.target;
    if (!target || typeof target.closest !== "function") return;
    if (target.closest("[data-chat-open]")) { track("chat_open"); return; }
    if (target.closest("[data-slides-open]")) { track("slides_open"); return; }
    var link = target.closest("#contact a[href]");
    if (link) track("contact_click", { method: linkMethod(link) });
  }, true);
})();
