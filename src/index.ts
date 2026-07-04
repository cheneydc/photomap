#!/usr/bin/env node

import { argv, exit, stderr, stdout } from "node:process"
import { resolve } from "node:path"
import { scan } from "./scanner.js"
import { buildRoute } from "./router.js"
import { generate } from "./generator.js"
import { resolve as resolvePhotos } from "./resolver.js"

function parseArgs(): { dir: string; aiKey?: string; output: string } {
  const args = argv.slice(2)
  let dir = ""
  let aiKey: string | undefined
  let output = "index.html"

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

    await generate(groups, output)
    stderr.write(`Generated: ${output}\n`)
  } catch (err) {
    stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
    exit(1)
  }
}

main()
