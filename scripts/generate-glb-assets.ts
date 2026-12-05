/**
 * Offline GLB Asset Generator
 * Run via: npx tsx scripts/generate-glb-assets.ts
 * Outputs binary glTF 2.0 files to public/models/*.glb
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  buildBaseBodyGroup,
  buildHairBobGroup,
  buildHairSpikesGroup,
  buildTopJacketGroup,
  buildTopTeeGroup,
} from '../src/three/models/proceduralAssets';

// Minimal FileReader polyfill required by Three.js GLTFExporter in Node.js
if (typeof (globalThis as { FileReader?: unknown }).FileReader === 'undefined') {
  class NodeFileReader {
    result: ArrayBuffer | string | null = null;
    onloadend: (() => void) | null = null;
    onerror: ((err: unknown) => void) | null = null;

    readAsArrayBuffer(blob: Blob) {
      blob
        .arrayBuffer()
        .then((ab) => {
          this.result = ab;
          this.onloadend?.();
        })
        .catch((err) => this.onerror?.(err));
    }

    readAsDataURL(blob: Blob) {
      blob
        .arrayBuffer()
        .then((ab) => {
          const b64 = Buffer.from(ab).toString('base64');
          const mime = blob.type || 'application/octet-stream';
          this.result = `data:${mime};base64,${b64}`;
          this.onloadend?.();
        })
        .catch((err) => this.onerror?.(err));
    }
  }
  (globalThis as { FileReader: unknown }).FileReader = NodeFileReader;
}

const exporter = new GLTFExporter();

function exportGroupToGLB(group: THREE.Object3D, outPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    exporter.parse(
      group,
      (result) => {
        if (result instanceof ArrayBuffer) {
          fs.writeFileSync(outPath, Buffer.from(result));
          const kb = (result.byteLength / 1024).toFixed(1);
          process.stdout.write(`Generated ${outPath} (${kb} KB)\n`);
          resolve();
        } else {
          reject(new Error(`Expected binary ArrayBuffer for ${outPath}`));
        }
      },
      (err) => reject(err),
      { binary: true }
    );
  });
}

async function main() {
  const outDir = path.resolve('public/models');
  fs.mkdirSync(outDir, { recursive: true });

  const assets: Array<{ filename: string; build: () => THREE.Object3D }> = [
    { filename: 'base_body_male.glb', build: () => buildBaseBodyGroup('male') },
    { filename: 'base_body_female.glb', build: () => buildBaseBodyGroup('female') },
    { filename: 'hair_bob.glb', build: buildHairBobGroup },
    { filename: 'hair_spikes.glb', build: buildHairSpikesGroup },
    { filename: 'top_tee_male.glb', build: () => buildTopTeeGroup('male') },
    { filename: 'top_tee_female.glb', build: () => buildTopTeeGroup('female') },
    { filename: 'top_jacket_male.glb', build: () => buildTopJacketGroup('male') },
    { filename: 'top_jacket_female.glb', build: () => buildTopJacketGroup('female') },
  ];

  for (const item of assets) {
    const group = item.build();
    await exportGroupToGLB(group, path.join(outDir, item.filename));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
