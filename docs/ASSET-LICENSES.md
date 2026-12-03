# Asset licence ledger

Every visual asset shipped by the app is listed here with its origin and licence. No third-party image files are used.

| Asset | Location | Origin | Licence / status |
|---|---|---|---|
| 72 base collectible characters | `src/art/creatures.js` (parametric SVG built at runtime) | Original code written for this project (2026-11-24). Shapes are generic geometric primitives (circles, ellipses, paths); no tracing or copying of existing artwork or of any known game/franchise character. | Project-owned. **Status: placeholder (原創佔位插畫，待美術定稿)** — shown as such in the UI. |
| Special-collection look | same generator, re-using the base item's spec | Original | Project-owned, placeholder |
| AI-generated collectible figures (trial, 3 approved: land-01, ocean-07, tech-10 adult) | `assets/creatures/*.webp`, listed in `src/data/art-manifest.js` | Generated 2026-11-25 with Google Antigravity `generate_image` (model version not exposed by the tool) from prompts in `art/prompts/` (`scripts/art-prompts.mjs`); background removed by `scripts/art-process.py`. Generation log: `art/raw/generation-log.csv` (raw files not committed). | **Status: trial, not yet cleared for publication.** Before deploying: confirm Google's generative-AI terms for this use, keep the log, and re-check that no figure resembles an existing franchise character (the first legendary-dragon draft was rejected for this reason). |
| 2.5D zoo props (bushes, coral, crates, crystals …) | `src/art/zoo-props.js` (SVG) | Original code written for this project | Project-owned |
| Six habitat scenes + 6 class-milestone decorations | `src/art/scenes.js` (SVG) | Original code written for this project | Project-owned, placeholder |
| Emoji used as icons (🌳 🌊 ☁️ ⚙️ 🦴 ✨ 🎉 …) | UI text | Unicode characters rendered by the viewer's system emoji font | Rendered by the OS; no image files are bundled |
| Fonts Orbitron, Rajdhani, Share Tech Mono | loaded from Google Fonts (existing v5.1 behaviour) | Google Fonts | SIL Open Font License 1.1 |
| Sound effects | Web Audio synthesis in `index.html` (existing v5.1) | Generated at runtime | No audio files |

## ComfyUI local pilot — 2026-12-01

Historical pilot status: the three files originally entered review_pending, with the puppy restricted to a pairing experiment. **The user approved the revised adult dog and puppy from `84f974d` on 2026-12-03, then approved bg-land from `f2373aa` on the same date.** Approval records supersede the pilot restrictions for these exact image hashes only.

| Component | Official source | Licence / use |
|---|---|---|
| FLUX.2 Klein 4B distilled FP8 | [BFL model/licence](https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8) | Apache-2.0; local inference. The 9B/non-commercial model is not used. |
| Qwen3 4B mixed FP8 encoder | [Comfy-Org repack](https://huggingface.co/Comfy-Org/z_image) | Repository declares Apache-2.0; verified with the native Flux2 loader. |
| Klein VAE | [BFL VAE](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B/tree/main/vae), [licence](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B/blob/main/LICENSE.md) | Apache-2.0. Downloaded from the Klein repository itself. |
| Style references | Three existing approved WebP files | Existing Antigravity trial provenance remains applicable; derivative reference use does not clear pending publication/IP review. |

Repositories, revisions, sizes and SHA-256 are pinned in `art/workflows/models.lock.json`. Seeds, prompts, workflow/reference/output hashes and times are recorded in `pilot-evidence.json` and local per-attempt records. No weights, raw images or API keys are committed.

Apache-2.0 permits commercial model use subject to its terms; it does not prove a particular output is free of third-party IP claims. Human output/IP review and the reference-image licence review remain required. No franchise names were added to prompts. SDXL and Qwen-Image-Edit-2511 were researched but not downloaded or used.

## Human-approved ComfyUI dog pair — 2026-12-03

使用者於 **2026-12-03 核准** `84f974d` 的兩張修正版。Both were generated locally on **2026-12-02 UTC** with FLUX.2 Klein 4B distilled FP8, the pinned Qwen3 encoder and Klein VAE listed above (**Apache-2.0**). Original prompts, model/reference/workflow hashes and seeds remain in `art/approved.json` approval provenance and the historical pilot evidence. `chroma-warm` postprocessing removes the reviewed spill while preserving the original PNG; promotion copies the exact reviewed WebP bytes. This approval does not authorize merging or deployment. The existing Antigravity reference-provenance notice remains applicable.

| Key / production file | Generated at (UTC) | Reviewed PNG SHA-256 | Reviewed / production WebP SHA-256 |
|---|---|---|---|
| `land-02_adult` / `assets/creatures/land-02_adult.webp` | 2026-12-02T04:06:58.073Z | `3ada4e4875c65f1e2d949f9a18f1c700d05ed151bc7e9089df2e6f36e03c9f46` | `63cfd2e5838fd9fa893c79f0a39459873c5d2159ef74c16d22be2a8c9c436cdb` |
| `land-02_young` / `assets/creatures/land-02_young.webp` | 2026-12-02T04:11:47.867Z | `dce3c3a22b6edb73cdff60a947140a9433090623d308af0380f364f06ce455f0` | `b50ebfedace74744c27211318014f3ec2780dd29a576d319ba9b268597178525` |

## Human-approved land backdrop — round 3, 2026-12-03

**使用者於 2026-12-03 核准** `f2373aa` 的 `bg-land`。Generated locally at **2026-12-01T09:30:37.572Z** with the pinned FLUX.2 Klein 4B FP8 / Qwen3 encoder / Klein VAE components (**Apache-2.0**), using the historical approved style references with their existing provenance notice retained. `assets/creatures/bg-land.webp` is the exact reviewed **1920×864 RGB, 43910-byte** 20:9 crop; reprocessing with existing QC reproduced identical bytes. PNG SHA `294805457bd7e019cc2054b745c08c6b36f99dba3e29b9820653d837babbbb48`; WebP SHA `6ca948f7748469986c49d551398d5e849aebeaf882264b6816df27f6fef7ca18`. Approval does not authorize main merge/deployment. Full provenance is in `art/approved.json`.


2026-12-03 first-land attempt: `land-03_adult` generated locally with the same pinned Apache-2.0 components, then **rejected for wrong species / reference identity leakage**. It is not a shipped or pending candidate. PNG SHA `25140c3831cbfc85a6bbf27077bfa5b69490aabf390db355ad1ebe3d23f0d8d8`; rejected WebP SHA `351de3427c7b58a333332f189cb0f47b300b02ef10ffadadb22f5cc7db4f4bd2`. Images stay local; the public report contains metadata only. Public overview sheets display approved references and empty/rejected slots, not the failed output. Other five planned images were not generated. No new licence clearance/human approval is inferred.

## Character content provenance

Round-three diagnostic comparison (generated **2026-12-04 Asia/Taipei**, 2026-12-03T16:10:37Z / 16:11:43Z): same pinned FLUX.2 Klein 4B FP8, Qwen3-4B text encoder and FLUX.2 VAE Apache-2.0 components listed above; no new weights or external image sources. A uses no image; B uses the user's approved project bg-land. Both fail technical/species review and are **not approved, not pending production candidates**. Original PNGs remain local. Raw SHA A `f64150e72d73766c8ce2fdcc8fc1a57bbc15bc5ccd2e901769429b12743efa4c`; B `ac2127075236d9acce0807107d50339abcd4428b43d3fc03e370ef2097095dbf`. `assets/candidates/round3-capybara-controls.webp` contains explicitly labelled review evidence only, alongside the approved project dog; source records and hashes are in its adjacent JSON. Status sheets show empty six-slot production positions and approved project dog references. No human approval, commercial clearance or permission to deploy is inferred from a generated/technically rejected comparison.

- Land-world roster and rarities: confirmed by the user (see `src/data/catalog.js`, `confirm: 'U'`/`'UE'`).
- Ocean / Sky / Tech / Prehistoric / Fantasy rosters: expert proposals from the 3.0 design document (`confirm: 'E'`), **not** individually approved by the user; teacher can review and adjust.
- Tech and Fantasy characters are original fictional designs (e.g. 巡邏機器狗, 苔蘚精靈). Generic mythological concepts (dragon, phoenix, unicorn, griffin) are public-domain ideas; the visual designs are original.
- Fact cards are written for this project in plain language for primary-school pupils; prehistoric cards explicitly note that 翼龍, 滄龍 and 猛獁象 are not dinosaurs.

## Before replacing placeholders with final illustrations
1. Record artist / tool, creation date, licence (or work-for-hire agreement) for each file in this table.
2. If generative AI tools are used, record the tool, prompt and the tool's commercial-use terms; check the result does not imitate an existing franchise character.
3. Keep stable item IDs (`land-01` …); only the art reference changes.

## Bundled code

| Code | Location | Origin | Licence |
|---|---|---|---|
| QR Code encoder (byte mode, error correction level M, versions 1–10) | `src/vendor/qr.js` | Written for this project (2026-11-27) from the ISO/IEC 18004 algorithm. Its structure (Reed–Solomon divisor and remainder, block interleaving, function patterns, mask penalty) follows Project Nayuki's "QR Code generator library". It is bundled because the teacher page's CSP does not load scripts from a CDN. | Project Nayuki's library is MIT-licensed: "Copyright © Project Nayuki. Permission is hereby granted, free of charge, to any person obtaining a copy of this software… THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND." (MIT License, https://www.nayuki.io/page/qr-code-generator-library). Tested by `tests/qr.test.mjs` (round trip through an independent reader + published reference values). |
