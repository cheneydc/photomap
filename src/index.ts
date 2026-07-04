#!/usr/bin/env node

import { argv, exit, stderr } from "node:process"
import { homedir } from "node:os"
import { resolve, join } from "node:path"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { scan } from "./scanner.js"
import { buildRoute } from "./router.js"
import { generate, generateThumbnails } from "./generator.js"
import { resolve as resolvePhotos } from "./resolver.js"
import type { AiConfig } from "./resolver.js"
import type { DayGroup } from "./types.js"

export const JOURNALS_DIR = join(homedir(), "PhotoMap")
const JOURNALS_FILE = join(JOURNALS_DIR, "journals.json")

interface JournalEntry {
  file: string
  label: string
  thumbnails: string[]
  createdAt: string
}

function parseArgs(): { dir?: string; aiConfig?: AiConfig; output?: string; serve: boolean; port: number } {
  const args = argv.slice(2)
  let dir: string | undefined
  let aiEndpoint: string | undefined
  let aiModel: string | undefined
  let aiKey: string | undefined
  let output: string | undefined
  let serve = false
  let port = 3456

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--ai-endpoint" && i + 1 < args.length) {
      aiEndpoint = args[++i]
    } else if (args[i] === "--ai-model" && i + 1 < args.length) {
      aiModel = args[++i]
    } else if (args[i] === "--ai-key" && i + 1 < args.length) {
      aiKey = args[++i]
    } else if (args[i] === "--output" && i + 1 < args.length) {
      output = args[++i]
    } else if (args[i] === "--serve") {
      serve = true
    } else if (args[i] === "--port" && i + 1 < args.length) {
      port = parseInt(args[++i])
    } else if (!args[i].startsWith("--")) {
      dir = args[i]
    }
  }

  let aiConfig: AiConfig | undefined
  if (aiEndpoint && aiModel) {
    aiConfig = { endpoint: aiEndpoint, model: aiModel, apiKey: aiKey }
  }

  return { dir, aiConfig, output, serve, port }
}

function deriveOutputName(groups: DayGroup[]): string {
  const dates = groups.map((g) => g.date).filter(Boolean)
  const datePart = dates.length === 1 ? dates[0] : `${dates[0]}_${dates[dates.length - 1]}`

  const placeCounts = new Map<string, number>()
  for (const group of groups) {
    for (const photo of group.photos) {
      if (photo.placeName && photo.placeName !== "Unknown Location") {
        placeCounts.set(photo.placeName, (placeCounts.get(photo.placeName) ?? 0) + 1)
      }
    }
  }

  let placePart = "PhotoMap"
  if (placeCounts.size > 0) {
    const top = [...placeCounts.entries()].sort((a, b) => b[1] - a[1])[0][0]
    placePart = top.replace(/[^a-zA-Z0-9\u4e00-\u9fff\s-]/g, "").trim().replace(/\s+/g, "_")
  }

  return `${datePart}_${placePart}.html`
}

async function loadJournals(): Promise<JournalEntry[]> {
  try {
    const data = await readFile(JOURNALS_FILE, "utf-8")
    return JSON.parse(data)
  } catch {
    return []
  }
}

async function saveJournal(entry: JournalEntry): Promise<void> {
  await mkdir(JOURNALS_DIR, { recursive: true })
  const journals = await loadJournals()
  journals.unshift(entry)
  await writeFile(JOURNALS_FILE, JSON.stringify(journals, null, 2), "utf-8")
}

export async function runPipeline(dir: string, aiConfig?: AiConfig, output?: string): Promise<string> {
  const emit = (line: string) => process.stderr.write(line + "\n")

  emit("PROGRESS:scan:0:1")
  const photos = await scan(dir, (current, total) => {
    emit(`PROGRESS:scan:${current}:${total}`)
  })
  emit(`Found ${photos.length} photos (${photos.filter((p) => p.hasGps).length} with GPS)`)

  if (aiConfig) {
    emit("Running AI place inference...")
    const resolved = await resolvePhotos(photos, aiConfig, (current, total) => {
      emit(`PROGRESS:ai:${current}:${total}`)
    })
    photos.length = 0
    photos.push(...resolved)
    emit(`AI resolved ${photos.filter((p) => p.hasGps).length} locations`)
  }

  emit("PROGRESS:group:0:1")
  const groups = buildRoute(photos)
  emit(`Grouped into ${groups.length} days`)

  const outFile = output ?? deriveOutputName(groups)
  const outPath = join(JOURNALS_DIR, outFile)
  await mkdir(JOURNALS_DIR, { recursive: true })
  emit("PROGRESS:generate:0:1")
  await generate(groups, outPath, (percent) => {
    emit(`PROGRESS:generate:${percent}:100`)
  })
  emit(`Generated: ${outPath}`)

  const thumbnails = await generateThumbnails(photos.slice(0, 3))
  const topPlace = [...new Set(photos.map((p) => p.placeName).filter(Boolean))].slice(0, 2).join(", ")
  const label = `${groups[0]?.date ?? ""}${groups.length > 1 ? ` → ${groups[groups.length - 1].date}` : ""}${topPlace ? ` · ${topPlace}` : ""}`

  await saveJournal({ file: outFile, label, thumbnails, createdAt: new Date().toISOString() })

  return outPath
}

async function main() {
  const { dir, aiConfig, output, serve, port } = parseArgs()

  if (serve) {
    const { startServer } = await import("./server.js")
    await startServer(port)
    return
  }

  if (!dir) {
    stderr.write("Usage: npx tsx src/index.ts <photo-dir> [--ai-endpoint <url>] [--ai-model <name>] [--ai-key <key>] [--output <file>]\n")
    stderr.write("       npx tsx src/index.ts --serve [--port <port>]\n")
    exit(1)
  }

  try {
    await runPipeline(dir, aiConfig, output)
  } catch (err) {
    stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
    exit(1)
  }
}

const isMain = process.argv[1]?.includes("index")
if (isMain) {
  main()
}
