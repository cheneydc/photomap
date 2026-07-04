import { readFile, writeFile, mkdir } from "node:fs/promises"
import { dirname, extname } from "node:path"
import type { DayGroup } from "./types.js"

const DAY_COLORS = ["#E8A84C", "#6BBF8A", "#6B9FBF", "#BF8BBF", "#BF6B6B", "#6BBFBF", "#BFBF6B", "#BF8B6B"]

function getDayColor(index: number): string {
  return DAY_COLORS[index % DAY_COLORS.length]
}

function mimeType(ext: string): string {
  const map: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".heic": "image/heic",
    ".webp": "image/webp",
  }
  return map[ext.toLowerCase()] ?? "image/jpeg"
}

async function imageToDataUrl(filePath: string): Promise<string> {
  const buf = await readFile(filePath)
  const base64 = buf.toString("base64")
  return `data:${mimeType(extname(filePath))};base64,${base64}`
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
}

export async function generate(groups: DayGroup[], output: string): Promise<void> {
  const imagePromises: Promise<string>[] = []
  for (const group of groups) {
    for (const photo of group.photos) {
      imagePromises.push(imageToDataUrl(photo.filePath))
    }
  }
  const imageDataUrls = await Promise.all(imagePromises)

  let imgIndex = 0
  const groupsWithImages = groups.map((group) => ({
    ...group,
    photos: group.photos.map((p) => ({
      ...p,
      _dataUrl: imageDataUrls[imgIndex++],
    })),
  }))

  const dayButtons = groupsWithImages
    .map(
      (g, i) =>
        `<button class="day-btn${i === 0 ? " active" : ""}" data-day-index="${i}" style="--day-color: ${getDayColor(i)}">${g.date}</button>`
    )
    .join("\n          ")

  const timelineItems = groupsWithImages
    .map(
      (group, gi) => `
            <div class="day-section" data-day-index="${gi}">
              <div class="day-header" style="border-left-color: ${getDayColor(gi)}">
                <span class="day-label">${formatDate(group.date)}</span>
                <span class="day-count">${group.photos.length} photos</span>
              </div>
              ${group.photos
                .map(
                  (p, pi) => `
                <div class="timeline-photo" data-day-index="${gi}" data-photo-index="${pi}">
                  <img class="timeline-thumb" src="${p._dataUrl}" alt="${p.fileName}" loading="lazy" />
                  <div class="timeline-info">
                    <span class="timeline-time">${formatTime(p.timestamp)}</span>
                    <span class="timeline-place">${p.placeName ?? (p.hasGps ? `${p.latitude?.toFixed(4)}, ${p.longitude?.toFixed(4)}` : "Unknown Location")}</span>
                  </div>
                </div>`
                )
                .join("")}
            </div>`
    )
    .join("")

  const photoData = groupsWithImages.map((group) => ({
    date: group.date,
    route: group.route,
    photos: group.photos.map((p) => ({
      lat: p.latitude,
      lng: p.longitude,
      time: formatTime(p.timestamp),
      place: p.placeName ?? (p.hasGps ? `${p.latitude?.toFixed(4)}, ${p.longitude?.toFixed(4)}` : "Unknown Location"),
      dataUrl: p._dataUrl,
      hasGps: p.hasGps,
    })),
  }))

  const totalPhotos = groupsWithImages.reduce((s, g) => s + g.photos.length, 0)
  const totalDays = groupsWithImages.length

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>PhotoMap — Travel Memory Map</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"><\/script>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --bg: #0F0F12;
    --surface: #1A1A23;
    --text: #F1F0EC;
    --muted: #8B8B8B;
    --border: rgba(241,240,236,0.08);
    --accent: #E8A84C;
    --font: 'Satoshi', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
    --mono: 'JetBrains Mono', 'SF Mono', 'Fira Code', monospace;
  }
  html, body { height: 100%; background: var(--bg); color: var(--text); font-family: var(--font); }
  #app { display: flex; height: 100dvh; overflow: hidden; }
  #map { flex: 1; height: 100%; z-index: 0; }
  #timeline {
    width: 380px; min-width: 380px; height: 100%;
    background: var(--surface); border-right: 1px solid var(--border);
    display: flex; flex-direction: column; overflow: hidden;
    position: relative; z-index: 1;
  }
  #timeline-header {
    padding: 1.25rem 1.25rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  #timeline-header h1 {
    font-size: clamp(1.125rem, 2vw, 1.5rem);
    font-weight: 700; letter-spacing: -0.02em;
    color: var(--text);
  }
  #timeline-header p {
    font-size: 0.8125rem; color: var(--muted); margin-top: 0.25rem;
  }
  #timeline-scroll {
    flex: 1; overflow-y: auto; padding: 0.75rem 0;
  }
  #timeline-scroll::-webkit-scrollbar { width: 4px; }
  #timeline-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
  .day-section { margin-bottom: 0.25rem; }
  .day-header {
    padding: 0.5rem 1.25rem;
    border-left: 3px solid var(--accent);
    margin-bottom: 0.25rem;
  }
  .day-label { font-size: 0.8125rem; font-weight: 700; color: var(--text); display: block; }
  .day-count { font-size: 0.6875rem; color: var(--muted); font-family: var(--mono); }
  .timeline-photo {
    display: flex; align-items: center; gap: 0.75rem;
    padding: 0.5rem 1.25rem; cursor: pointer;
    transition: background 0.2s ease;
  }
  .timeline-photo:hover { background: rgba(232,168,76,0.06); }
  .timeline-photo.active { background: rgba(232,168,76,0.1); border-left: 2px solid var(--accent); padding-left: calc(1.25rem - 2px); }
  .timeline-thumb {
    width: 48px; height: 48px; border-radius: 0.5rem;
    object-fit: cover; flex-shrink: 0;
  }
  .timeline-info { min-width: 0; }
  .timeline-time { font-size: 0.75rem; font-weight: 500; color: var(--text); display: block; }
  .timeline-place { font-size: 0.6875rem; color: var(--muted); font-family: var(--mono); display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #date-switcher {
    position: fixed; top: 1rem; left: 50%; transform: translateX(-50%);
    z-index: 1000; display: flex; gap: 0.375rem;
    padding: 0.5rem; background: rgba(26,26,35,0.85);
    backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    border: 1px solid var(--border); border-radius: 2rem;
    overflow-x: auto; max-width: calc(100vw - 2rem);
    scroll-snap-type: x mandatory;
  }
  #date-switcher::-webkit-scrollbar { display: none; }
  .day-btn {
    flex-shrink: 0; padding: 0.375rem 0.875rem;
    border: 1px solid var(--border); border-radius: 1.5rem;
    background: transparent; color: var(--muted);
    font-size: 0.75rem; font-family: var(--mono); cursor: pointer;
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    scroll-snap-align: start; white-space: nowrap;
  }
  .day-btn:hover { color: var(--text); border-color: var(--muted); }
  .day-btn.active {
    background: var(--accent); color: #0F0F12; border-color: var(--accent);
    font-weight: 600;
  }
  .leaflet-popup-content-wrapper {
    background: var(--surface) !important; color: var(--text) !important;
    border-radius: 1rem !important; overflow: hidden;
    box-shadow: 0 8px 32px rgba(0,0,0,0.4) !important;
  }
  .leaflet-popup-tip { background: var(--surface) !important; }
  .leaflet-popup-content { margin: 0 !important; min-width: 240px; }
  .popup-image { width: 100%; max-height: 200px; object-fit: cover; display: block; }
  .popup-body { padding: 0.75rem 1rem; }
  .popup-time { font-size: 0.75rem; color: var(--muted); font-family: var(--mono); }
  .popup-place { font-size: 0.875rem; font-weight: 600; color: var(--text); margin-top: 0.125rem; }
  .leaflet-control-zoom a {
    background: var(--surface) !important; color: var(--text) !important;
    border-color: var(--border) !important;
  }
  @media (max-width: 767px) {
    #timeline {
      position: fixed; bottom: 0; left: 0; right: 0;
      width: 100%; min-width: unset; height: 40dvh;
      border-right: none; border-top: 1px solid var(--border);
      border-radius: 1rem 1rem 0 0; z-index: 1001;
      transform: translateY(calc(100% - 3rem));
      transition: transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    #timeline.open { transform: translateY(0); }
    #timeline-handle {
      display: flex; justify-content: center; padding: 0.5rem;
      cursor: pointer; user-select: none;
    }
    #timeline-handle::before {
      content: ''; width: 2.5rem; height: 4px;
      background: var(--muted); border-radius: 2px;
    }
    #date-switcher {
      top: 0.75rem; left: 0.75rem; right: 0.75rem;
      transform: none; max-width: none;
    }
  }
  @media (min-width: 768px) {
    #timeline-handle { display: none; }
  }
</style>
</head>
<body>
<div id="app">
  <div id="timeline">
    <div id="timeline-handle"></div>
    <div id="timeline-header">
      <h1>PhotoMap</h1>
      <p>${totalPhotos} photos · ${totalDays} days</p>
    </div>
    <div id="timeline-scroll">
      ${timelineItems}
    </div>
  </div>
  <div id="map"></div>
</div>

<div id="date-switcher">
  ${dayButtons}
</div>

<script>
(function() {
  const PHOTO_DATA = ${JSON.stringify(photoData)};
  const DAY_COLORS = ${JSON.stringify(DAY_COLORS)};

  const map = L.map('map', {
    zoomControl: true,
    attributionControl: false,
  }).setView([20, 0], 2);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
  }).addTo(map);

  PHOTO_DATA.forEach((day, di) => {
    const color = DAY_COLORS[di % DAY_COLORS.length];

    day.photos.forEach((photo) => {
      if (!photo.hasGps || photo.lat == null || photo.lng == null) return;

      const icon = L.divIcon({
        className: '',
        html: '<div style="width:40px;height:40px;border-radius:50%;overflow:hidden;border:2px solid ' + color + ';box-shadow:0 2px 8px rgba(0,0,0,0.3)"><img src="' + photo.dataUrl + '" style="width:100%;height:100%;object-fit:cover" /></div>',
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });

      const marker = L.marker([photo.lat, photo.lng], { icon }).addTo(map);

      marker.on('click', function() {
        L.popup({
          closeButton: false,
          offset: [0, -20],
          className: 'photo-popup',
        }).setLatLng([photo.lat, photo.lng])
          .setContent(
            '<img class="popup-image" src="' + photo.dataUrl + '" />' +
            '<div class="popup-body">' +
            '<div class="popup-time">' + day.date + ' · ' + photo.time + '</div>' +
            '<div class="popup-place">' + photo.place + '</div>' +
            '</div>'
          ).openOn(map);
      });
    });

    if (day.route && day.route.length >= 2) {
      const coords = day.route.map(function(p) { return [p.lat, p.lng]; });
      L.polyline(coords, {
        color: color,
        weight: 2.5,
        opacity: 0.7,
        smoothFactor: 1,
      }).addTo(map);
    }
  });

  function focusDay(di) {
    const day = PHOTO_DATA[di];
    const coords = [];
    day.photos.forEach(function(p) {
      if (p.hasGps && p.lat != null && p.lng != null) {
        coords.push([p.lat, p.lng]);
      }
    });
    if (coords.length > 0) {
      const bounds = L.latLngBounds(coords);
      map.flyToBounds(bounds, { padding: [60, 60], duration: 1.5 });
    }
  }

  document.querySelectorAll('.day-btn').forEach(function(btn) {
    btn.addEventListener('click', function() {
      document.querySelectorAll('.day-btn').forEach(function(b) { b.classList.remove('active'); });
      btn.classList.add('active');
      focusDay(parseInt(btn.dataset.dayIndex));
    });
  });

  document.querySelectorAll('.timeline-photo').forEach(function(el) {
    el.addEventListener('click', function() {
      const di = parseInt(el.dataset.dayIndex);
      const pi = parseInt(el.dataset.photoIndex);
      const photo = PHOTO_DATA[di].photos[pi];
      if (photo.hasGps && photo.lat != null && photo.lng != null) {
        focusDay(di);
        setTimeout(function() {
          map.setView([photo.lat, photo.lng], Math.max(map.getZoom(), 14), { animate: true, duration: 0.5 });
        }, 1600);
      }
    });
  });

  document.querySelectorAll('.day-btn')[0]?.click();
})();
<\/script>
</body>
</html>`

  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, html, "utf-8")
}
