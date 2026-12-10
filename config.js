/* Public site settings. No secrets belong in this file.
   bookingApi: origin of the booking Worker, with no path.
     Example, once it exists: "https://book.ram.vellamsetti.com"
   turnstileSiteKey: the Turnstile site key (public). The secret key stays in the Worker.
   Leave bookingApi empty until the Worker is deployed. The Book a call section
   then stays on "Booking opens soon."
   cfBeaconToken: the Cloudflare Web Analytics site token (public).
   clarityProjectId: the Microsoft Clarity project ID (public).
   Leave either empty and analytics.js does not load that service.
   askApi: origin of the Ask worker (ask-worker/), with no path, for example
     "https://ask.ram.vellamsetti.com". When set, Ask Ram sends questions there
     and Claude writes the answers. The Anthropic API key stays in the Worker.
     Leave it empty to keep the keyword-only guide. */
window.PORTFOLIO = {
  bookingApi: "",
  turnstileSiteKey: "",
  cfBeaconToken: "c2f6bb4454a84e7192eb1c76274354a1", // gitleaks:allow (public beacon token, shown in every page)
  clarityProjectId: "",
  askApi: ""
};
