#!/usr/bin/env node

import { argv, exit, stderr } from "node:process"
import { resolve } from "node:path"
import { scan } from "./scanner.js"
import { buildRoute } from "./router.js"
import { generate } from "./generator.js"
import { resolve as resolvePhotos } from "./resolver.js"
import type { DayGroup } from "./types.js"

function parseArgs(): { dir: string; aiKey?: string; output?: string } {
  const args = argv.slice(2)
  let dir = ""
  let aiKey: string | undefined
  let output: string | undefined

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--ai-key" && i + 1 < args.length) {
      aiKey = args[++i]
    } else if (args[i] === "--output" && i + 1 < args.length) {
      output = args[++i]
    } else if (!args[i].startsWith("--")) {
      dir = args[i]
    }
  }

  if (!dir) {
    stderr.write("Usage: npx tsx src/index.ts <photo-dir> [--ai-key <key>] [--output <file>]\n")
    exit(1)
  }

  return { dir: resolve(dir), aiKey, output }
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

async function main() {
  const { dir, aiKey, output } = parseArgs()

  try {
    stderr.write(`Scanning photos in: ${dir}\n`)
    const photos = await scan(dir)
    stderr.write(`Found ${photos.length} photos (${photos.filter((p) => p.hasGps).length} with GPS)\n`)

    if (aiKey) {
      stderr.write("Running AI place inference...\n")
      const resolved = await resolvePhotos(photos, aiKey)
      photos.length = 0
      photos.push(...resolved)
      stderr.write(`AI resolved ${photos.filter((p) => p.hasGps).length} locations\n`)
    }

    const groups = buildRoute(photos)
    stderr.write(`Grouped into ${groups.length} days\n`)

    const outFile = output ?? deriveOutputName(groups)
    await generate(groups, outFile)
    stderr.write(`Generated: ${outFile}\n`)
  } catch (err) {
    stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
    exit(1)
  }
}

main()
