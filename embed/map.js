(() => {
  "use strict";

  const legendStatuses = [
    { value: "independent", label: "Independent (listed)", color: "#16a34a" },
    { value: "pe-backed", label: "Private Equity", color: "#1281F0" },
    { value: "vc-backed", label: "Venture Capital", color: "#006FDF" },
    { value: "corporate-owned", label: "Corporate-owned", color: "#475569" },
    { value: "platform-affiliated", label: "Platform-affiliated", color: "#7c3aed" },
    { value: "franchise-affiliated", label: "Franchise-affiliated", color: "#0891b2" },
    { value: "unknown", label: "Unknown", color: "#64748b" },
  ];

  const statusByValue = new Map(legendStatuses.map((status) => [status.value, status]));
  const markets = Array.isArray(window.WOPlumbing_EMBED_MARKETS) ? window.WOPlumbing_EMBED_MARKETS : [];
  const aliases = new Map();
  for (const market of markets) {
    for (const alias of market.aliases || [market.id, market.pathSlug]) {
      aliases.set(String(alias).trim().toLowerCase(), market);
    }
  }

  const params = new URLSearchParams(window.location.search);
  const requestedMarket = (params.get("market") || "").trim().toLowerCase();
  const selectedMarket = aliases.get(requestedMarket);
  const title = selectedMarket
    ? `${selectedMarket.name} Plumbing ownership map – WhoOwnsYourPlumber.org`
    : "Plumbing ownership map – WhoOwnsYourPlumber.org";
  document.title = title;
  document.getElementById("accessible-title").textContent = title;
  document.getElementById("visible-title").textContent = selectedMarket
    ? `${selectedMarket.name} ownership map`
    : "Plumbing ownership map";

  if (selectedMarket) {
    document.getElementById("canonical-link").href =
      `https://whoownsyourplumber.org/map/${encodeURIComponent(selectedMarket.pathSlug)}/`;
    document.getElementById("map-credit").href =
      `https://whoownsyourplumber.org/map/${encodeURIComponent(selectedMarket.pathSlug)}/?ref=embed`;
  }

  const legend = document.getElementById("legend-items");
  for (const status of legendStatuses) {
    const item = document.createElement("li");
    const dot = document.createElement("span");
    dot.className = "legend-dot";
    dot.style.backgroundColor = status.color;
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = status.label;
    item.append(dot, label);
    legend.append(item);
  }

  const message = document.getElementById("map-message");
  if (typeof L === "undefined") {
    message.textContent = "The map library could not be loaded. The attribution and map link remain available.";
    return;
  }

  const map = L.map("map", {
    attributionControl: false,
    zoomControl: false,
    scrollWheelZoom: false,
  });
  L.control.zoom({ position: "topright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    referrerPolicy: "origin",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  }).addTo(map);

  const fallbackCenter = selectedMarket && Array.isArray(selectedMarket.mapCenter)
    ? selectedMarket.mapCenter
    : [39, -96];
  const fallbackZoom = selectedMarket && Number.isFinite(selectedMarket.mapZoom)
    ? selectedMarket.mapZoom
    : 4;
  map.setView(fallbackCenter, fallbackZoom);

  if (!selectedMarket) {
    message.textContent = requestedMarket
      ? "This market is not available in the embed. Open the full map to browse available markets."
      : "Select a market to show its available map points.";
    return;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
  }

  function getStatus(status) {
    return statusByValue.get(String(status || "").toLowerCase()) || statusByValue.get("unknown");
  }

  function confidenceLabel(confidence) {
    const normalized = String(confidence || "").toLowerCase();
    if (normalized === "confirmed") return "Confirmed";
    if (normalized === "reported") return "Reported";
    if (normalized === "under-review") return "Under review";
    return "Not available";
  }

  async function loadPoints() {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("/catalog-api/map-points.json", {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Map points request returned ${response.status}.`);
      const payload = await response.json();
      if (payload.ok !== true || !Array.isArray(payload.points)) {
        throw new Error("Map points response was not valid.");
      }

      const points = payload.points.filter((point) =>
        point
        && point.market === selectedMarket.id
        && typeof point.name === "string"
        && typeof point.slug === "string"
        && typeof point.city === "string"
        && Number.isFinite(point.latitude)
        && Number.isFinite(point.longitude),
      );
      if (points.length === 0) {
        message.textContent = "No mapped companies are available for this market yet.";
        return;
      }

      const bounds = [];
      for (const point of points) {
        const status = getStatus(point.status);
        const confidence = confidenceLabel(point.confidence);
        const recordUrl = `https://whoownsyourplumber.org/contractors/${encodeURIComponent(point.slug)}/?ref=embed`;
        const popup = [
          '<div class="popup-card">',
          `<strong>${escapeHtml(point.name)}</strong>`,
          `<p>${escapeHtml(status.label)}</p>`,
          `<p>Confidence: ${escapeHtml(confidence)}</p>`,
          `<p>${escapeHtml(point.city)}</p>`,
          `<a href="${escapeHtml(recordUrl)}" target="_blank" rel="noopener">View ownership record →</a>`,
          "</div>",
        ].join("");

        L.circleMarker([point.latitude, point.longitude], {
          radius: 7,
          color: "#ffffff",
          weight: 2,
          fillColor: status.color,
          fillOpacity: 0.92,
        }).bindPopup(popup).addTo(map);
        bounds.push([point.latitude, point.longitude]);
      }

      message.hidden = true;
      if (bounds.length > 1) {
        map.fitBounds(L.latLngBounds(bounds).pad(0.14), {
          maxZoom: Math.min(fallbackZoom + 2, 14),
        });
      }
    } catch (error) {
      message.textContent = error?.name === "AbortError"
        ? "Map points took too long to load. The map is still available."
        : "Map points could not be loaded. The map is still available.";
    } finally {
      window.clearTimeout(timeout);
    }
  }

  void loadPoints();
})();
