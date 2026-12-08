# Asset licence ledger

Every visual asset shipped by the app is listed here with its origin and licence. No third-party image files are used.

| Asset | Location | Origin | Licence / status |
|---|---|---|---|
| 72 base collectible characters | `src/art/creatures.js` (parametric SVG built at runtime) | Original code written for this project (2026-11-24). Shapes are generic geometric primitives (circles, ellipses, paths); no tracing or copying of existing artwork or of any known game/franchise character. | Project-owned. **Status: placeholder (原創佔位插畫，待美術定稿)** — shown as such in the UI. |
| Special-collection look | same generator, re-using the base item's spec | Original | Project-owned, placeholder |
| AI-generated collectible figures (3 style baselines: land-01, ocean-07, tech-10 adult) | `assets/creatures/*.webp`, listed in `src/data/art-manifest.js` | Generated 2026-11-25 with Google Antigravity `generate_image` (model version not exposed by the tool) from prompts in `art/prompts/` (`scripts/art-prompts.mjs`); background removed by `scripts/art-process.py`. Generation log: `art/raw/generation-log.csv` (raw files not committed). | **Status: owner-approved for publication (2026-12-07).** `art/approved.json` records `approvedBy: "user"`, `approvedOn: "2026-12-07"` for all three files (image bytes unchanged). Keep generation log; no figure resembles an existing franchise character (the first legendary-dragon draft was rejected). |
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

## Human-approved ComfyUI land batch 1 & 2 — rounds 4–5, 2026-12-07

**使用者於 2026-12-07 核准** 全部 10 張陸地成年角色（第一批：`land-03_adult` 水豚、`land-04_adult` 狐獴、`land-05_adult` 樹懶、`land-07_adult` 穿山甲、`land-08_adult` 耳廓狐；第二批：`land-06_adult` 小貓熊、`land-09_adult` 長頸鹿、`land-10_adult` 臺灣黑熊、`land-11_adult` 雲豹、`land-12_adult` 雪豹；連同已核准的 `land-01_adult`、`land-02_adult`，陸地世界 12 隻成年角色全數齊備）。Generated locally on **2026-12-07** via pure text-to-image (zero animal reference images) with the pinned FLUX.2 Klein 4B distilled FP8, Qwen3-4B encoder and Klein VAE (**Apache-2.0**), then reprocessed from the original PNGs with `scripts/art-qc.py --cutout-method white-connected` (`border-connected-neutral-white-v2`, ground contact shadows, leg-gap pockets & stray specks cleaned and verified on dark/light sheets) and listed in `src/data/art-manifest.js` via `scripts/art-process.py --manifest-only`. Full provenance is in `art/approved.json`.

| Key / production file | Original PNG SHA-256 | Production WebP SHA-256 |
|---|---|---|
| `land-03_adult` / `assets/creatures/land-03_adult.webp` | `e95804ca26958ecc31675c71a692835cc16819f05a76eef9784a4928a5ccdaeb` | `c62389cce165a67f861e2feec08d28072c7f65c2672a87e273481a1d6da3a4c4` |
| `land-04_adult` / `assets/creatures/land-04_adult.webp` | `c4d092fedba160fd162df2e3a0a1f527041731c13cb20dc785c559127132e2a2` | `452189d964d952288eeadce11edf9fc39d592a2ff7d0ff5b22b8b1ffe6421f72` |
| `land-05_adult` / `assets/creatures/land-05_adult.webp` | `a3981973c98f8ac2420a7860eebb60e0f68c11300d8ad92630c0ac6a5147e36b` | `c07eadf327f9c2b151639dc135f4c348f255798bb3b88ea191e84d0f26198c37` |
| `land-06_adult` / `assets/creatures/land-06_adult.webp` | `add1985afa4da1d44fe314d69f61f8ed6c060ff215f7129dfacfb98019b00fb3` | `45045213f26a6601e7fecb86153ba304f0d4c8b3a363e6de7998316f43d4a759` |
| `land-07_adult` / `assets/creatures/land-07_adult.webp` | `6db282b6c84cc6487e91d1615718c8cd8cfebd65341b0048749c341deadd2568` | `e5923629921067b2b26d307526f0ed32aaa2fec8af47d486394b3548cc377f31` |
| `land-08_adult` / `assets/creatures/land-08_adult.webp` | `09730b116ccd9c24b1a79eeb3f57f871c4fd7ed4ea8916c648a883ceb516cacc` | `0b9185598f32b689c4d06c1dd8077eb6ecfc95e22e94dc313f4a43c229dbcd81` |
| `land-09_adult` / `assets/creatures/land-09_adult.webp` | `1931b6db16e2afb016c28cbf5d4ee6a80ee6bc619303753871d9b6354f5665d7` | `f2d1453f5a90728e4b7dcee4a7a4b62c51c69866f3e66f09452789a01d08e33a` |
| `land-10_adult` / `assets/creatures/land-10_adult.webp` | `168c846650a25d329712e30e4f2e4e8b4fdffe82ae8c88ba1c552c8f7f8b0199` | `e22f69d0669d68644b846e4f974eb7c0419759edb4023da0e5e5998fa1136da2` |
| `land-11_adult` / `assets/creatures/land-11_adult.webp` | `7a1a9da654eb68152d3dd3e0ed6839268e0376171073f550a52acb47770709a2` | `6beb3da4018222cfccc2251f3825011e36eb741d6494424128592c0458aa9b5d` |
| `land-12_adult` / `assets/creatures/land-12_adult.webp` | `b5ed6f8ef2ec679135cf7413d4e2e21e2c3528b1f89a2e7d40a594b2157ab6a9` | `25bbbb99dbf7659ef6027705d75f66150303b7ee08f68d76570dcda2be57cde3` |

## Chief-approved (on behalf of user) ComfyUI ocean batch 3 & 4 — rounds 6–7, 2026-12-07

**Chief 依主人 2026-12-07 授權代審核准** 10 張海洋世界成年角色（第三批：`ocean-01_adult` 小丑魚、`ocean-02_adult` 海星、`ocean-03_adult` 寄居蟹、`ocean-04_adult` 海馬、`ocean-05_adult` 河豚、`ocean-06_adult` 水母；第四批：`ocean-08_adult` 章魚、`ocean-10_adult` 虎鯨、`ocean-11_adult` 鯨鯊、`ocean-12_adult` 藍鯨；`ocean-09_adult` 魟魚未核准，不收錄；連同基準 `ocean-07_adult` 共 11/12 隻海洋成年角色）。Generated locally on **2026-12-07** via pure text-to-image (zero reference images) with the pinned FLUX.2 Klein 4B distilled FP8, Qwen3-4B encoder and Klein VAE (**Apache-2.0**), reprocessed from original PNGs with `scripts/art-qc.py` (`white-connected` / `white-connected-coral` for `ocean-02_adult`), verified on dark/light sheets (`ocean-02` cyan rim and `ocean-03` foot shadow removed), recorded in `art/approved.json` (`approvedBy: "chief-on-behalf-of-user"`, `approvedOn: "2026-12-07"`), and rebuilt into `src/data/art-manifest.js` via `scripts/art-process.py --manifest-only`.

| Key / production file | Original PNG SHA-256 | Production WebP SHA-256 |
|---|---|---|
| `ocean-01_adult` / `assets/creatures/ocean-01_adult.webp` | `3837521e5ae2fa83a0dfb3a9102f4775adf142a036fd93ab284a8227c2c8e6f8` | `a5c4bde07f99b8018ebd3164e402963a7e8463b2ead2be1e38d535e00c6d2298` |
| `ocean-02_adult` / `assets/creatures/ocean-02_adult.webp` | `8c3d35839ab07ce6bedec3b1dfe4a3dd76f2b7cf97ad2f25a9eb6fefb5e66210` | `51cb848786fb0f4771b263d4654990a41282a89e91615e53069fef597101ee79` |
| `ocean-03_adult` / `assets/creatures/ocean-03_adult.webp` | `2410d5be4442be825cd6e61ccacccce4fccf16fd1448d9ab52b0167b07d3fd5a` | `544b5a0c2f4cb07c2a16565f5b37099a2519d35543f2a25f5928a98f56388722` |
| `ocean-04_adult` / `assets/creatures/ocean-04_adult.webp` | `f9fb2d335b323e0df4ef8e21c76945879399097966c0d491244b5252a03a1d95` | `1754fdb589ace3a8a4c071dd060c205c9e09072089fa214c990d1c1e025ccbfc` |
| `ocean-05_adult` / `assets/creatures/ocean-05_adult.webp` | `653d05dbc064b9ead641e195f7a31f3386d4df9a8de194e6cd0568b05d4b3464` | `2f664e2fb56dd3f4ef73158abeef617053798066f865849731ec3727c4a2eec9` |
| `ocean-06_adult` / `assets/creatures/ocean-06_adult.webp` | `44106de7ffcab6ad8196a8431b2f7ae1e3399e04aaf5329a1229abab9588c617` | `1da1b14f60c83b7ab78bd9406418af7f2162d338e155414567989d0f5713d07d` |
| `ocean-08_adult` / `assets/creatures/ocean-08_adult.webp` | `d3ff88fc91d0dada80c5cc3108fdc9f0556bf94a17176e20b02b984243c8b188` | `91d0306349eced1329e87bf525db3702a3fa0f1d8336a9cba3b2410d8fed5574` |
| `ocean-10_adult` / `assets/creatures/ocean-10_adult.webp` | `9a162d26654c7a952ca7bc50f7112215d986bd943d82ecce30de269435aa0670` | `04e09cf5fd302b0879f4ba05df113818a9e9b38860051fed74d08390e81a9545` |
| `ocean-11_adult` / `assets/creatures/ocean-11_adult.webp` | `4c658305650fa5222203d2f8bbf1fd1a2672940f0d8af6c5c20b9e56fec721f1` | `9e071c793dd6cd10c447a66e9075ad8fd37e3bedbdf8b8dca95f37627a9b03d6` |
| `ocean-12_adult` / `assets/creatures/ocean-12_adult.webp` | `b44446e4d7bb8fb215f42a0350d49a800bcbb8eca3b36ccb7165ecb071269043` | `d8da37744fdc8bba5f518a62f403b00843a607e563a17d36ab05a20909e4d1da` |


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
