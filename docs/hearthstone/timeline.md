# Hearthstone date badge timeline

The resource key is `hearthstone/timeline.json`. It contains separate ordered timelines for patch versions, card series, and in-game years. The first year entry has an open start and represents Years 1 & 2. The version on a date with multiple builds comes from the highest build number. Series and year entries carry the names imported into the reference catalog. Year entries also carry the calendar year, associated set IDs, and colors. The website still accepts older snapshots without the added fields.

## Import and export

Apply the local and remote Drizzle migrations for the year table and the series reference before running this workflow on existing targets.

1. Run the desktop Hearthstone **Sync patches** action to import client build metadata from the hsdata repository into `hearthstone.patches`.
2. In the desktop Hearthstone **Version management** page, choose **导入系列与炉石年** beside the patch synchronization action. It uses the configured hsdata and unpack paths, and imports series and years without synchronizing patches. The CLI below runs the same importer. It reads series names from the client enum and the matching build's `GLOBAL.txt`, named years from historical `GLUE.txt` revisions, and Years 1 & 2 from the localized shop heading in `SHOP_TIER.json`. It writes both catalogs in a local transaction and assigns each series to the year in effect on its release date.
3. Run the exporter. It reads `hearthstone.patches`, `hearthstone.sets`, and `hearthstone.years` from one database snapshot. It has no separate localization input. The exported year groups derive their set IDs from the catalog links.

Run the commands from the repository root. `DATABASE_URL` in the selected environment file must point to the local reference database.

```sh
bun --env-file=scripts/.env run apps/app-console-desktop/scripts/import-hearthstone-timeline.ts --dry-run
bun --env-file=scripts/.env run apps/app-console-desktop/scripts/import-hearthstone-timeline.ts
bun --env-file=scripts/.env run scripts/hearthstone/export-timeline.ts \
  --output ../asset/hearthstone/timeline.json
```

By default the importer reads the neighboring `data/hearthstone/hsdata` and `data/hearthstone/unpack` directories. Use `--hsdata`, `--unpack`, or `HEARTHSTONE_ASSEMBLY` to select other locations. The assembly should match the series build in the import metadata. The default metadata records release dates, classifications, colors, and source identifiers. Use `--metadata` to supply updated metadata for a newer build.

The development site's `ASSET_BASE_URL` points at the local asset root, for example `http://localhost:8889`. Without `--output`, the exporter writes to `.scratch/hearthstone-assets`. It replaces the file only after the combined data validates.

## Publish

On the reference publisher host, configure the existing rclone asset remote and set the following for the desktop process.

- `HEARTHSTONE_TIMELINE_PUBLISH_TARGET` is the exact reference database target name.
- `HEARTHSTONE_TIMELINE_ASSET_REMOTE` is the existing resource bucket root in rclone syntax. For the existing asset deployment host it is `cloudflare:image`.
- `HEARTHSTONE_TIMELINE_ASSET_ROOT` is the local asset mirror used for full asset syncs. Set it to the same root that the asset deployment script reads.
- If the desktop process cannot find rclone on its executable path, set `HEARTHSTONE_TIMELINE_RCLONE` to the binary path.

For that target, the reference publish task validates the timeline before mirroring the database, then writes the local asset mirror and uploads only the fixed timeline object. A dry run validates without uploading. If uploading fails, retry the same reference publish after fixing the resource destination. Other configured database targets are unaffected.

Publish the first snapshot before deploying the site version that consumes it. Verify the asset URL returns a JSON response and the card history shows the expected patch. The site caches validated snapshots in production while local development reads each export immediately.

Cloudflare's default cache eligibility excludes JSON resources. To edge-cache this object, scope a cache rule to the asset hostname and exact `/hearthstone/timeline.json` path. Verify `CF-Cache-Status` on a repeated public request at rollout. Further updates take effect as the CDN and site caches expire.
