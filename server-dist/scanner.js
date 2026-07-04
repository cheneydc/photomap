import { readdir, stat } from "node:fs/promises";
import { join, extname } from "node:path";
import exifr from "exifr";
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".heic", ".webp"]);
async function scanDir(dir) {
    const files = [];
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
            files.push(...(await scanDir(fullPath)));
        }
        else if (IMAGE_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
            files.push(fullPath);
        }
    }
    return files;
}
export async function scan(dir) {
    const stats = await stat(dir);
    if (!stats.isDirectory()) {
        throw new Error(`Not a directory: ${dir}`);
    }
    const files = await scanDir(dir);
    if (files.length === 0) {
        throw new Error(`No image files found in: ${dir}`);
    }
    const photos = [];
    for (const filePath of files) {
        try {
            const gpsData = await exifr.gps(filePath);
            const allData = await exifr.parse(filePath, {
                xmp: false,
                iptc: false,
                icc: false,
            });
            const hasGps = Boolean(gpsData?.latitude && gpsData?.longitude);
            photos.push({
                filePath,
                fileName: filePath.split("/").pop() ?? filePath,
                timestamp: allData?.DateTimeOriginal
                    ? new Date(allData.DateTimeOriginal).toISOString()
                    : new Date().toISOString(),
                latitude: gpsData?.latitude ?? undefined,
                longitude: gpsData?.longitude ?? undefined,
                width: allData?.ImageWidth ?? 0,
                height: allData?.ImageHeight ?? 0,
                hasGps,
            });
        }
        catch {
            photos.push({
                filePath,
                fileName: filePath.split("/").pop() ?? filePath,
                timestamp: new Date().toISOString(),
                width: 0,
                height: 0,
                hasGps: false,
            });
        }
    }
    return photos;
}
