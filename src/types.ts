export interface Photo {
  filePath: string
  fileName: string
  timestamp: string
  latitude?: number
  longitude?: number
  placeName?: string
  width: number
  height: number
  hasGps: boolean
}

export interface DayGroup {
  date: string
  photos: Photo[]
  route: { lat: number; lng: number }[]
}
