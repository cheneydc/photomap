import type { Photo, DayGroup } from "./types.js"

function getDateKey(timestamp: string): string {
  return timestamp.slice(0, 10)
}

export function buildRoute(photos: Photo[]): DayGroup[] {
  const sorted = [...photos].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  )

  const groups = new Map<string, Photo[]>()
  for (const photo of sorted) {
    const key = getDateKey(photo.timestamp)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(photo)
  }

  const result: DayGroup[] = []
  for (const [date, dayPhotos] of groups) {
    const route = dayPhotos
      .filter((p) => p.hasGps && p.latitude !== undefined && p.longitude !== undefined)
      .map((p) => ({ lat: p.latitude!, lng: p.longitude! }))

    result.push({ date, photos: dayPhotos, route })
  }

  return result
}
