// 批次 E0：由主人已收下的 GLB 產生 LOD（只讀來源，輸出到指定資料夾）。結果放進 assets/3d/，明細見 assets/3d/manifest.json。
// 這支工具的套件不在專案依賴裡（避免 sharp 等原生套件進 CI）：在專案外另開資料夾安裝
//   npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer sharp
// 再把本檔複製過去執行：node build-3d-lod.mjs <來源根目錄（含 models/web 與 accessories/final-glb）> <輸出資料夾>
// 目標：只產 LOD2（角色 5,000 面／512、髮型與頭背配件 800 面／256）；原版與 LOD1 用 Media 交件。
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, textureCompress, meshopt, prune, dedup } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs'; import path from 'node:path';

const [srcRoot, outDir] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
fs.mkdirSync(outDir, { recursive: true });

const tris = (doc) => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0), 0);

async function lod(src, out, targetTris, texSize) {
  const doc = await io.read(src);
  const before = tris(doc);
  const ratio = Math.min(1, targetTris / before);
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.05, lockBorder: false }));
  // 若第一次仍超過目標（誤差上限擋住），放寬誤差再做一次
  for (const err of [0.2, 1]) if (tris(doc) > targetTris * 1.02) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: targetTris / tris(doc), error: err, lockBorder: false }));
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality: 80 }), dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(out, doc);
  const after = tris(doc);
  return { src: path.basename(src), out: path.basename(out), trisBefore: before, trisAfter: after, texSize, sizeKB: +(fs.statSync(out).size / 1024).toFixed(1) };
}

const report = [];
// Media 交件（batchE-assets）已提供：光頭底原版、角色 LOD1、20 件配件 LOD1、4 款髮型。這支只補 LOD2：
//   角色光頭底 5,000 面、4 款髮型各 800 面、頭部與背部 8 件配件各 800 面（來源為原版配件）。
const accDir = path.join(srcRoot, 'accessories', 'final-glb');
const media = path.join(srcRoot, 'batchE-assets');
report.push(await lod(path.join(media, 'char-b-base.glb'), path.join(outDir, 'char-b-lod2.glb'), 5000, 512));
for (const n of ['01', '02', '03', '04']) report.push(await lod(path.join(media, 'hair', `hair-${n}.glb`), path.join(outDir, `hair-${n}-lod2.glb`), 800, 256));
for (const f of fs.readdirSync(accDir).filter((f) => /^(head|back)-0\d\.glb$/.test(f)).sort()) {
  report.push(await lod(path.join(accDir, f), path.join(outDir, f.replace('.glb', '-lod2.glb')), 800, 256));
}
fs.writeFileSync(path.join(outDir, 'lod-report.json'), JSON.stringify(report, null, 1));
console.table(report);
