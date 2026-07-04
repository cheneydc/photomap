import { readFile, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { extname } from "node:path"
import type { Photo } from "./types.js"

const CACHE_FILE = ".photomap-cache.json"

export interface AiConfig {
  endpoint: string
  model: string
  apiKey?: string
}

interface CacheEntry {
  latitude: number | null
  longitude: number | null
  placeName: string
}

type Provider = "openai" | "anthropic"

function detectProvider(endpoint: string): Provider {
  if (endpoint.includes("anthropic.com")) return "anthropic"
  return "openai"
}

function normalizeEndpoint(url: string): string {
  const u = url.replace(/\/+$/, "")
  if (detectProvider(u) === "anthropic") {
    return u.endsWith("/messages") ? u : `${u}/messages`
  }
  return u.endsWith("/chat/completions") ? u : `${u}/chat/completions`
}

const PROMPT_TEXT =
  'You are a travel photo location analyst. Given a photo, identify the likely geographic location (city, landmark, region). Return ONLY valid JSON with these fields: latitude (number), longitude (number), placeName (string, e.g. \'Eiffel Tower, Paris\'). If you cannot determine the location, return {"latitude": null, "longitude": null, "placeName": "Unknown Location"}.'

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

async function callAI(base64: string, mime: string, config: AiConfig): Promise<{ latitude: number | null; longitude: number | null; placeName: string }> {
  const endpoint = normalizeEndpoint(config.endpoint)
  const provider = detectProvider(config.endpoint)
  const headers: Record<string, string> = { "Content-Type": "application/json" }

  if (provider === "anthropic") {
    headers["x-api-key"] = config.apiKey ?? ""
    headers["anthropic-version"] = "2023-06-01"
  } else {
    if (config.apiKey) headers["Authorization"] = `Bearer ${config.apiKey}`
  }

  const body = provider === "anthropic"
    ? {
        model: config.model,
        max_tokens: 200,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: PROMPT_TEXT },
            { type: "image", source: { type: "base64", media_type: mime, data: base64 } },
          ],
        }],
      }
    : {
        model: config.model,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: PROMPT_TEXT },
            { type: "image_url", image_url: { url: `data:${mime};base64,${base64}` } },
          ],
        }],
        max_tokens: 200,
      }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`AI API error (${res.status}): ${text}`)
  }

  const data = await res.json()
  const text = provider === "anthropic"
    ? data?.content?.[0]?.text ?? ""
    : data?.choices?.[0]?.message?.content
      ?? data?.candidates?.[0]?.content?.parts?.[0]?.text
      ?? ""

  const jsonMatch = text.match(/\{[\s\S]*\}/)
  if (!jsonMatch) throw new Error("No JSON found in AI response")

  return JSON.parse(jsonMatch[0])
}

export async function testConnection(config: AiConfig): Promise<{ ok: boolean; error?: string }> {
  const endpoint = normalizeEndpoint(config.endpoint)
  const provider = detectProvider(config.endpoint)
  const headers: Record<string, string> = { "Content-Type": "application/json" }

  if (provider === "anthropic") {
    headers["x-api-key"] = config.apiKey ?? ""
    headers["anthropic-version"] = "2023-06-01"
  } else {
    if (config.apiKey) headers["Authorization"] = `Bearer ${config.apiKey}`
  }

  const body = provider === "anthropic"
    ? { model: config.model, max_tokens: 10, messages: [{ role: "user", content: "Reply with only the word: OK" }] }
    : { model: config.model, messages: [{ role: "user", content: "Reply with only the word: OK" }], max_tokens: 10 }

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const text = await res.text()
      return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 200)}` }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
}

export async function resolve(photos: Photo[], config: AiConfig, onProgress?: (current: number, total: number) => void): Promise<Photo[]> {
  const cache = await loadCache()
  const results: Photo[] = []

  const toResolve: { photo: Photo; hash: string }[] = []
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
        latitude: cached.latitude ?? undefined,
        longitude: cached.longitude ?? undefined,
        placeName: cached.placeName,
        hasGps: cached.latitude !== null && cached.longitude !== null,
      })
      continue
    }
    toResolve.push({ photo, hash })
  }

  const total = toResolve.length
  for (let i = 0; i < total; i++) {
    const { photo, hash } = toResolve[i]
    onProgress?.(i + 1, total)

    try {
      const mime = mimeType(extname(photo.filePath))
      const base64 = await imageToBase64(photo.filePath)
      const result = await callAI(base64, mime, config)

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
