/**
 * Asset manifest format.
 *
 * Every externally authored asset (GLB character, texture, audio) is registered
 * here with its byte size and SHA-256 digest. The loader refuses to build a scene
 * from bytes that do not match, so a character's identity cannot silently drift.
 */

export interface AssetEntry {
  /** Path relative to the site root, e.g. "assets/characters/fox/Fox.glb". */
  path: string;
  /** File size in bytes. */
  bytes: number;
  /** Lowercase hex SHA-256 of the file contents. */
  sha256: string;
  /** Human-readable provenance, copied into ATTRIBUTION.md. */
  license?: string;
  source?: string;
}

export interface AssetManifest {
  schemaVersion: 1;
  generatedBy: string;
  assets: AssetEntry[];
}
