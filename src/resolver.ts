import { readFile, writeFile, mkdir } from "node:fs/promises"
import { existsSync } from "node:fs"
import { createHash } from "node:crypto"
import { extname } from "node:path"
import type { Photo } from "./types.js"

const CACHE_FILE = ".photomap-cache.json"

interface CacheEntry {
  latitude: number
  longitude: number
  placeName: string
}

async function loadCache(): Promise<Record<string, CacheEntry>> {
  try {
    const data = await readFile(CACHE_FILE, "utf-8")
    return JSON.parse(data)
  } catch {
    return {}
  }
}

async function saveCache(cache: Record<string, CacheEntry>): Promise<void> {
  await writeFile(CACHE_FILE, JSON.stringify(cache, null, 2), "utf-8")
}

function fileHash(filePath: string): string {
  return createHash("md5").update(filePath).digest("hex")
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

async function imageToBase64(filePath: string): Promise<string> {
  const buf = await readFile(filePath)
  return buf.toString("base64")
}

function isGeminiKey(key: string): boolean {
  return !key.startsWith("sk-")
}

async function callGemini(base64: string, mime: string, apiKey: string): Promise<{ latitude: number; longitude: number; placeName: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: "You are a travel photo location analyst. Given a photo, identify the likely geographic location (city, landmark, region). Return ONLY valid JSON with these fields: latitude (number), longitude (number), placeName (string, e.g. 'Eiffel Tower, Paris'). If you cannot determine the location, return {\"latitude\": null, \"longitude\": null, \"placeName\": \"Unknown Location\"}." },
          { inline_data: { mime_type: mime, data: base64 } },
        ],
      }],
    }),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Gemini API error (${res.status}): ${text}`)
  }

  const data = await res.json()
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? ""
  const jsonMatch = text.match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw new Error("No JSON found in Gemini response")

  return JSON.parse(jsonMatch[0])
}

async function callOpenAI(base64: string, mime: string, apiKey: string): Promise<{ latitude: number; longitude: number; placeName: string }> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "You are a travel photo location analyst. Given a photo, identify the likely geographic location (city, landmark, region). Return ONLY valid JSON with these fields: latitude (number), longitude (number), placeName (string, e.g. 'Eiffel Tower, Paris'). If you cannot determine the location, return {\"latitude\": null, \"longitude\": null, \"placeName\": \"Unknown Location\"}." },
            { type: "image_url", image_url: { url: `data:${mime};base64,${base64}` } },
          ],
        },
      ],
      max_tokens: 200,
    }),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`OpenAI API error (${res.status}): ${text}`)
  }

  const data = await res.json()
  const text = data?.choices?.[0]?.message?.content ?? ""
  const jsonMatch = text.match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw new Error("No JSON found in OpenAI response")

  return JSON.parse(jsonMatch[0])
}

export async function resolve(photos: Photo[], apiKey: string): Promise<Photo[]> {
  const cache = await loadCache()
  const useGemini = isGeminiKey(apiKey)

  const results: Photo[] = []

  for (const photo of photos) {
    if (photo.hasGps) {
      results.push(photo)
      continue
    }

    const hash = fileHash(photo.filePath)
    const cached = cache[hash]
    if (cached) {
      results.push({
        ...photo,
        latitude: cached.latitude,
        longitude: cached.longitude,
        placeName: cached.placeName,
        hasGps: cached.latitude !== null && cached.longitude !== null,
      })
      continue
    }

    try {
      const mime = mimeType(extname(photo.filePath))
      const base64 = await imageToBase64(photo.filePath)

      const result = useGemini
        ? await callGemini(base64, mime, apiKey)
        : await callOpenAI(base64, mime, apiKey)

      cache[hash] = result
      await saveCache(cache)

      results.push({
        ...photo,
        latitude: result.latitude ?? undefined,
        longitude: result.longitude ?? undefined,
        placeName: result.placeName,
        hasGps: result.latitude !== null && result.longitude !== null,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      process.stderr.write(`  [warn] AI inference failed for ${photo.fileName}: ${msg}\n`)
      results.push({
        ...photo,
        placeName: "Unknown Location",
        hasGps: false,
      })
    }
  }

  return results
}
