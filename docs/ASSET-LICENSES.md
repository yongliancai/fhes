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
| 3D character `char-b` and 20 accessories, with LOD copies | `assets/3d/` (see `assets/3d/manifest.json`) | Character: concept image from the local ComfyUI FLUX.2 Klein 4B pipeline (2026-12-21), model generated with Tripo3D, rigged, animated and reduced in Blender (2026-12-23). Accessories: 16 generated locally with Hunyuan3D-2 and 4 (`feet-01`…`feet-04`) with Tripo3D H3.1 (2027-01-02, 120 credits). Bald base, 4 hairstyles, colour mask, character LOD1 and accessory LOD1 made by Media in local Blender 5.3 from those files (2027-01-02, no paid credits). LOD2 copies made by `scripts/build-3d-lod.mjs` (2027-01-02). Source files: `outputs\fhes-3d-character-20261221\`. | **Status: owner accepted the 20 accessories, the character and the Media hairstyles and recolouring for the project (2027-01-02); not yet published.** Commercial-use terms still to be confirmed by the owner before deployment: Tripo3D output rights depend on the account plan; Hunyuan3D-2 output is under the Tencent Hunyuan Community License (territory limits exclude the EU, UK and South Korea). Designs are original and do not imitate an existing franchise character. |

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

## Chief-approved (on behalf of user) full-catalog promotion — rounds 8–39, 2026-12-07

**Chief 依主人 2026-12-07 授權代審核准**（`approvedBy: "chief-on-behalf-of-user"`，紀錄來源：本機 `art/raw/chief-approvals-20261207.json` 與 `final-185-summary-20261207.json`）。本批升格 148 件：成年角色 46、幼年角色 64、棲地背景 5、道具與里程碑 33。Generated locally on **2026-12-07/08** with the same pinned FLUX.2 Klein 4B distilled FP8, Qwen3-4B encoder and Klein VAE (**Apache-2.0**); young figures used the approved adult figure as a ReferenceLatent (recorded per key in `art/approved.json` → `provenance.referenceHashes`). Each production file is the **exact reviewed QC WebP** (no re-encode); raw and WebP SHA-256 match the reviewed candidate lists (`candidates-batch*.json`). Manifest rebuilt with `scripts/art-process.py --manifest-only`.

Not promoted in this batch (blocking `promotionReprocessChecklist`, follow-up PR): `fan-lantern`, `fantasy-06_young`, `fantasy-09_adult`, `land-10_young`, `ms-2`, `ocean-03_young`, `prehistoric-04_young`, `prehistoric-06_young`, `sky-03_adult`, `sky-11_young`, `tech-02_young`. Non-blocking cleanup items promoted unchanged (open polish list in the PR): `fan-crystal`, `fan-mushroom`, `fantasy-02_adult`, `fantasy-02_young`, `fantasy-03_adult`, `fantasy-06_adult`, `fantasy-08_young`, `land-grass`, `land-rock`, `land-tree`, `ms-4`, `ocean-anchor`, `ocean-kelp`, `ocean-rock`, `ocean-seagrass`, `pre-fern`, `prehistoric-01_adult`, `sky-08_young`, `tech-03_young`, `tech-07_young`, `tech-08_adult`, `tech-08_young`.

| Key / production file | Original PNG SHA-256 | Production WebP SHA-256 |
|---|---|---|
| `land-01_young` / `assets/creatures/land-01_young.webp` | `18a4a51f018480c441594549b2fdb7f6096c9b333de418e0793ba4c5cf153e28` | `9af8ca8f77cbcb99a094c73885636639d61cb40f34a33cd806d727ca03ac17da` |
| `land-03_young` / `assets/creatures/land-03_young.webp` | `d1d2da4e341b9bc0dcc7b886a403fe34927288121efd57ad29b6ae9ff00280bc` | `642a7cc16610f9cafa516a94286109640a03334aec8c6726740f7e784b403036` |
| `land-04_young` / `assets/creatures/land-04_young.webp` | `7cf4f80f318395d81a0c93c6e2ce1217f66c95f051e99694c64a3fdba9a95e88` | `d17d6cc8dc5a2ec18a5c7627e0b5e0d6d93374d1ad151c09bd0b0e2090bac0fd` |
| `land-05_young` / `assets/creatures/land-05_young.webp` | `ca773b597b61a79674d4bc4eee0b52ca918aa5e59be71b3e6ebaa72817355b11` | `e986747c8ee3af388acfa26c1b70f454c54ad762ae84f60b3186be32b6e85d77` |
| `land-06_young` / `assets/creatures/land-06_young.webp` | `d514ec517324466e92bc1c3abe566d3f524b8cc924e7b3014f89d575b7535069` | `c720dbaa720515b0213e94b28e8cde34d04186d8230e843b21be64dd8bda0f33` |
| `land-07_young` / `assets/creatures/land-07_young.webp` | `09db902489bbe775f8245abc67392f71dbd49f1a07bd995cc982337eac1a9885` | `2c1da386f1747115263ddd5f951dba9889dfa8df12274e719923bf978a7222fa` |
| `land-08_young` / `assets/creatures/land-08_young.webp` | `4b635a1fbb82b75e0156ad915e65504e0f461058ac7ef732107f4e3b3f69c6a8` | `8edf4e08ec95bd40b5e25282f5a6d6e3726710121afac25a322c741d6ac7016a` |
| `land-09_young` / `assets/creatures/land-09_young.webp` | `734d21f720e32dacd90cd574ee84f3668ee19eb61d9b0facc2120652b8002a4f` | `230ec9be9c2b13730583068f4639727db49589ed1b05fc626cb09d21606c6a93` |
| `land-11_young` / `assets/creatures/land-11_young.webp` | `3c9ecdc267ae083d8269e2a8989b1e64f7964d0d9db46cd0537d1942de526bb9` | `211310d281b76d37d66a70ffaf285435d6a33cf48217a108b0ca83ffe0e3a920` |
| `land-12_young` / `assets/creatures/land-12_young.webp` | `e10f06c85e0c5f5dd8a43370928ac8a947dffe0294230aad0b2337005bbb3fef` | `973383693e803370a25ad15d7266af058054182a57b33121ccb63e703268547a` |
| `ocean-01_young` / `assets/creatures/ocean-01_young.webp` | `e7792be5646f10a31e19e27adb024c712eed60bc48c3a0f3b9b8a208fef0340c` | `f8384024220cb9ad228fe5feb2847701baa4f89293856b8cb8999097215ade96` |
| `ocean-02_young` / `assets/creatures/ocean-02_young.webp` | `7513decf202091fa47bcc9cc1f47d070d45086b14f22ed5d0eaee5c66385e346` | `0bcfae6ba51cfc9fa3418f47e81cdb0dabaf723e0f1a13f6dbbebd1e9eec049b` |
| `ocean-04_young` / `assets/creatures/ocean-04_young.webp` | `524c23d099a401962e6aaee8d674498f6abc69a3372131962a085e5a9594c175` | `0887e3dbd4aa6a925ce5ce306995e8db16110aa54cbc301ce906a0c747ebd63b` |
| `ocean-05_young` / `assets/creatures/ocean-05_young.webp` | `dabc362d60cdb44a69fa542a911bb2177ed74acb6548b7b425df5764b914e9d7` | `597ad68f827aaa3e363df64cb6794db7f900f666149a240e8c20e11331d5c36a` |
| `ocean-06_young` / `assets/creatures/ocean-06_young.webp` | `421c397988a7881db60feb5bcdecb5490d233ad64758fa7b604b5bcbaa8dbfd2` | `7cf618be087095494da3e7f0b32e39b63aec0ee413ad2b297db90f08d0e400c3` |
| `ocean-07_young` / `assets/creatures/ocean-07_young.webp` | `d7cd1a38452ad38bc7632bfe2ae78f93354065f6f61339fc074152140c4bd8b9` | `3cba47a83c14c44b6de8d531153ade1c85f49034678eca551ed7c4817a46920e` |
| `ocean-08_young` / `assets/creatures/ocean-08_young.webp` | `ac7fd37e01c8a601bede090be91da02c709e30db002b213fdbca6c05cf0d9b49` | `73a0bf3fd2b421010dfc7b47b9b82ca9947c9bc589e81da735ad725577e3df4a` |
| `ocean-09_adult` / `assets/creatures/ocean-09_adult.webp` | `f04da28fc80af780a84d13a73a8e395f605e3ad7d17ecc96cb4eccd4b9512c86` | `dd65f388e64d1b9c564c72f429f6e5aed7a0477c6732d4f5f2a520fcffd1fe3c` |
| `ocean-09_young` / `assets/creatures/ocean-09_young.webp` | `1f5531bb3d9f29e0fee4c65bf360d431d21abb92a9c778a0c48eb46cacc5c16d` | `aa5735dc511d9e0d0b01db0e1ac6133d022103e5a0b81f3a8cb72508a2be9216` |
| `ocean-10_young` / `assets/creatures/ocean-10_young.webp` | `4afb020ac38cdbaf773415c6908e365a5262e57a5947161d581f1575ef7bf826` | `6d2773765572aa5c4b9b7d7b4d3499acf9b0d621c3fe5676d131e38b2284aa20` |
| `ocean-11_young` / `assets/creatures/ocean-11_young.webp` | `78a622e65f51bbe5cbbf5d377eb8ff66ba52e64071932e294784e8f6aad78128` | `64c6e62a234af909d6e11b736aecb294edb85a75fc7304c3c643a70a67073b69` |
| `ocean-12_young` / `assets/creatures/ocean-12_young.webp` | `9e62c9ca61c84e3f6418e8922d379c830f480980808a2a009dcd1291fd160f58` | `7f6d17c468fa6c920db20a0f8b8d6c850f313fc1488fb44b444582412b17cc97` |
| `sky-01_adult` / `assets/creatures/sky-01_adult.webp` | `123e2fc4284c5ca21a53ba7dae49d68fe18dbdc9a257758b0ff9b5bfe720173d` | `3a1d4a20862c3094a6203bd3fe6eb6291c6bbdea53449b1718546fa979c5376f` |
| `sky-01_young` / `assets/creatures/sky-01_young.webp` | `1d116dbb342371d1cb09ef109500f24827fd8ad4ae82ca96763319d8bd9b0371` | `7004a5830e0997e6c109db6b3606e199f48392d531373a5243b6a303945ca9d0` |
| `sky-02_adult` / `assets/creatures/sky-02_adult.webp` | `4635c28a573dc0f04027563f5cf283caae95a9cf59e96411412725a936596297` | `e491a893628a838870c6e812e3bbf8c2199efcd493f77285ca527c571baa9a78` |
| `sky-02_young` / `assets/creatures/sky-02_young.webp` | `bc283e009003ce80bc049310a9032b7cf299a6e756fce5242bef47a653f59f60` | `bcad03ac680ac1cde92efa3d1c18860ffe39674aaefb431331af28bb81de477e` |
| `sky-03_young` / `assets/creatures/sky-03_young.webp` | `ccc3e4749105d49e3c0b8fd2528a86b247aeb79b15ba8a21e9f8caa1717aeb02` | `03ea6b49bd01369e0464f5af429507ed37bb6d4fd6978ad01a8d10737cbe38b4` |
| `sky-04_adult` / `assets/creatures/sky-04_adult.webp` | `d3baa37d143df16315537ab6a56ba77df42e88ccd999dec53c491ca313e7085d` | `ce7f3b071e6107b6872896d42758d48207eea582829a96a1d2de7aa36bd3c61d` |
| `sky-04_young` / `assets/creatures/sky-04_young.webp` | `672945fc10fcd7e71309634b31df783b97eedda430c1d4d0b0b032320824ac7d` | `309e6bc6573c9accae31a5915074ee44b73899fbfd9df8f38a62d3252a767e2f` |
| `sky-05_adult` / `assets/creatures/sky-05_adult.webp` | `8dc160faf8b2de3b60f36d2b987900ae6188a3cd64b297bca5c25d887e6c7940` | `a3f5a2d9aa49a7c8e8ddf4bb608a06806035122b5e3396e775cb195a60a41d3b` |
| `sky-05_young` / `assets/creatures/sky-05_young.webp` | `b9e7465a236769880097239ee3e0a23d220e19842ed8f3bbc129aae02f9b8e38` | `5441f6b4ce90e480cd7c4e34728145cc9af6a3c313e87f892c51ecf4f614ffcc` |
| `sky-06_adult` / `assets/creatures/sky-06_adult.webp` | `ce005567afac0f09c24c4ab0915ce22e04fa8c230d925ca775c17fa86c1ea2d5` | `8ca598c3d0e8b098e17bb58865e4938ad8f524cc3b2143148cc52d16e704410d` |
| `sky-06_young` / `assets/creatures/sky-06_young.webp` | `118c9b6fe0d0b2524f605419452f9066b5020143a74bdf4c203f6b662ade258f` | `0458381794526252471f7c34b8eb04aa62394f0771ecc3d1a5f4b21fbeadfc51` |
| `sky-07_adult` / `assets/creatures/sky-07_adult.webp` | `4ad55c349846d6cdb636c6502a46a4f75ebcba92268adbe2dc8ef76085d6471e` | `d9965c5275dbefa626c69770ac561a8084cfa1c68cf2ef91461b1d70a52a51cd` |
| `sky-07_young` / `assets/creatures/sky-07_young.webp` | `6bdecbf2f90c05fb8abd9d0af0c9436bb2f657fbe9522e3d53b3ac0bff37dd7f` | `eedeadcdf3f64a257e2dfa9a2f8e89977baf242b0fe89f678411969ee6f50ad4` |
| `sky-08_adult` / `assets/creatures/sky-08_adult.webp` | `324686e60049456699b5ec3f398ea5b3b720e201f7481bd5c0f625dcf03dd77f` | `4ee61c8f92810c7989ec081a3d995cc345a97f9f48f2eb8d6bc2142e8690fbf3` |
| `sky-08_young` / `assets/creatures/sky-08_young.webp` | `1d35f7ae74deed3e7b8daeb07633928556eebc3b2bda886604107b323b4462bb` | `d68de6c4e2fe7e48756a38224189dc6ad09921d14f4e15a2fe7327341be216c3` |
| `sky-09_adult` / `assets/creatures/sky-09_adult.webp` | `a997190e25b1559eae31e4c08962c10e721e0ace199171c64401ec1ec08c333a` | `905c4c28b04a6ad0e3eda7263234ebd095ba7ba5b9db7be7f1d1c95c76ef9a86` |
| `sky-09_young` / `assets/creatures/sky-09_young.webp` | `50511fdc8ad0bf08c18ca487849f3c3c7303a55f961ae58b27bb17403ec7572e` | `d0c13af9da256d2db5d4b820a46eb9c0d3eddbf3936b04fe9aa3cafd2d0277cb` |
| `sky-10_adult` / `assets/creatures/sky-10_adult.webp` | `f27d27a1c1f82568d6c85fd9646eae34beb7743e59ace628722e75c2b0fb78fb` | `c095a0fdf48e57cfed0c719a0122996dcba7fbd354b7a96a5f7a9be398266340` |
| `sky-10_young` / `assets/creatures/sky-10_young.webp` | `4e16d15c8c07f9757ce21a7324e9e34b0b0764ac2b5fc2a5ff1d6885a3bcba34` | `5d758398d6e0b2a98698a4c3fa4d01c32ab88a78bc2c378b61eb8de2995cc745` |
| `sky-11_adult` / `assets/creatures/sky-11_adult.webp` | `331a7fad8d5ae0f8f1329bb9eeb369d7c0f20515759aecb55b131f256cc2ec77` | `ed06ccb5c1406eaffda5f047a06a78c3c2e6058f609cd88920b2631d2220c9a4` |
| `sky-12_adult` / `assets/creatures/sky-12_adult.webp` | `77918b032dbc3045cba4da50717d4883d238b4682429928c949ee28955f446b3` | `a4be7a575078192b2f652202a743ee19ee1aa9d221921f5c8b36df0bfe35eb0e` |
| `sky-12_young` / `assets/creatures/sky-12_young.webp` | `978b7fde55cc683d2e43210bcc56bcbfdd02d1acf2de534507e2cab1e6da1d13` | `823454a2ec8eee6883fb9ec4714cc1119de987d3372d3eda7cc4e6efe489fdfe` |
| `tech-01_adult` / `assets/creatures/tech-01_adult.webp` | `0dd1def4090ea520a9159a0ae3d58c416edbe61baf2e08cafad4c31d0fbaf66b` | `45320aa104a5685dae3cffa4112bf8af15c33ed8ebb454369e9d25f70ad51e54` |
| `tech-01_young` / `assets/creatures/tech-01_young.webp` | `61fe773a5659f67fcb68647378d10f4c321995e3fffe4b57645b3efe3be6e103` | `e4aa5dc02bf234624d9fc11cb4ffd97923cb53a69f8096c8a83b1b8125965fe1` |
| `tech-02_adult` / `assets/creatures/tech-02_adult.webp` | `5fa1e6415d867527fdeafb81efac6fd00ee31d42e5f65f094c1734a1ac26d87f` | `6ce041f673d1ae53138d6abdc7922d0437b4d6517f3182201c6abb31dfc1a5c4` |
| `tech-03_adult` / `assets/creatures/tech-03_adult.webp` | `8f192015bdcc2be9cbdc21daece38b7a8b46bf103ace9f49a5c9ecc66b6a0dbb` | `a42b520707ef3f33b5c810172435313b775430b24c15c3fef50a348cbbb594c0` |
| `tech-03_young` / `assets/creatures/tech-03_young.webp` | `3019150dcc006c6f8b2b29e520bc588dba45587420d0ed92218c29e37aaa5136` | `ac96a8ae427c9ecec394a7e6c539169b0393dee73f6cf5cb99049a9110cad5a9` |
| `tech-04_adult` / `assets/creatures/tech-04_adult.webp` | `e65513d8975efefea268658207dc5a7ad4eee2451119882ae806c8a245cbaeac` | `6de12e64f064fb3c3ebe0116d3402ffb40b17a75684e04cd1fd16586294e020b` |
| `tech-04_young` / `assets/creatures/tech-04_young.webp` | `c37d552fd08f9facad17e1283a7a89fc6f2ca70cabcd427779781bf7620033dc` | `1fcfbf5a1e0a482f1075b1fff0babe54ca40bbb300c8a52a8eadd2a9a3ee20a9` |
| `tech-05_adult` / `assets/creatures/tech-05_adult.webp` | `f8f5c87b9eb822cfb95073a078d7e279d40a2795e7514092ced26f8f69d93661` | `3dde8d5b78a98e7ce02b5c5fa3a884ccf9a0006f4b8b7c8adf1792497727fb29` |
| `tech-05_young` / `assets/creatures/tech-05_young.webp` | `ba8d12f006b573cfcae6b38426b1267af7910fb7ba8063477337f9099bf8ed43` | `1e3334ae4b7b375b8c5655de604b3f328b2d4ccd55a09fbe0b008b71b92ff618` |
| `tech-06_adult` / `assets/creatures/tech-06_adult.webp` | `dbaef35537b221af6f7385f393e0d27c35fb750fd9cc36f49fbc20909ef14641` | `c56ca42f17eeb867731fffa68fce120136b7b51ad62f72641ac092547fac4365` |
| `tech-06_young` / `assets/creatures/tech-06_young.webp` | `391d0dc75f3d319e2aed85140c790e3a6209a0f6de45c6c201f15199ca1ac0f0` | `d5631e39b51bb6ac9adfc6e25b8d91eda27fb4f406c46031337c7eab0f07f588` |
| `tech-07_adult` / `assets/creatures/tech-07_adult.webp` | `9365fa58514a8536947f7ab2bdfdaba1d04042a172400b2f2a3d14e24a884203` | `d2f8e6d7cdfdf27bd62cec6f3c870b6ff114be50ab13a8dbf83c68d96e783622` |
| `tech-07_young` / `assets/creatures/tech-07_young.webp` | `cb51b8e735381fd8c344387e9353f6e47b0fe2856dd7c437d44f9859256b7c0d` | `5f67db6864d9638956e113cd057cd2c044d915615b822c8a793e875a7448941c` |
| `tech-08_adult` / `assets/creatures/tech-08_adult.webp` | `f798f7043474ce67eea38c895468852a5fd6430736ffda90f5dd418f90b3c1e4` | `ce538be0ded2f6216944b7a6ce7b352aa7a83e2ca2bab9bdc68396ff9fe1c083` |
| `tech-08_young` / `assets/creatures/tech-08_young.webp` | `53d51645f60ee556ad4e02c58ce1c900e415f1e47c36916d8e60f16c99802617` | `f9b29502520fccc69534466f9282086db8ed8d7d96b2f44c071d0ea7cadd19e0` |
| `tech-09_adult` / `assets/creatures/tech-09_adult.webp` | `26ecea0bd6967c909415a88c2ced4a9b5484ec2c187e68846fc371476ae49b93` | `e65f01a1110c3b51a61d6fae3975ac2faca4878cf7e48edb628c9bc78046621b` |
| `tech-09_young` / `assets/creatures/tech-09_young.webp` | `2bd8413b6ce5a1bd7e8442a393946944d67bce4538d99c3b1d5c2bbc174518eb` | `dd3e3e371510dbeae61277485e50e5a4f31c38a1f69a6cb12cba8fa4308a412b` |
| `tech-10_young` / `assets/creatures/tech-10_young.webp` | `3e09f1ca67128c1cd0f36ebf19b91306b8f6cd7e35cadf3325a6451e73afffb0` | `102fed01586e7bb232bb3750daaa0f31e51c580dc8859662e5478f65efe35d3b` |
| `tech-11_adult` / `assets/creatures/tech-11_adult.webp` | `989c1f96d7e2871be9d09ce3ff02ab38bf69594da2e69ec377de941a514af1d7` | `c4bab6986b810516fe936111ef6d66324e7a5238c7dc5579d441f1918ee9910e` |
| `tech-11_young` / `assets/creatures/tech-11_young.webp` | `65b5516d58835035e22d0b1ff096e8e2af687266cce1955941caf5e5ab2a8b04` | `8c9479e1241f992feea49cc029736b0c9fd3d20fb56227bab9be5c691097e202` |
| `tech-12_adult` / `assets/creatures/tech-12_adult.webp` | `10732fabc0d221b48236f4faef97e165ec371f2ab550f086f8309ad84133da6d` | `83a331ef732cab91d0eaf2aaf0d601648d2d5880f5a42472b10a79d63046475e` |
| `tech-12_young` / `assets/creatures/tech-12_young.webp` | `74bbd4cfb543138b14522520ce1333325b60b70933c68f3e5db702307aa1aeeb` | `76cbfa657ad9b61699efc52359a2b371afdbc01914a73dd2e3b0031b760e7f00` |
| `prehistoric-01_adult` / `assets/creatures/prehistoric-01_adult.webp` | `e2b9edb863ef0599e4fd05a2e1adf3372a0908ac939344aa515ce2406cd62fa1` | `4f9e000e2f8ecd0c556caa2176cc45a52bb32a52639cb1b77951c46130b99e9c` |
| `prehistoric-01_young` / `assets/creatures/prehistoric-01_young.webp` | `fe9b183fe59b77bc3b2a273ca89927d02593a40d85b2a6e6a8a95f2e5920ba27` | `4b8727b2b95df8a76ddf5753f44e372dff0a53edbe37e1ddf6d4c3452bd443a6` |
| `prehistoric-02_adult` / `assets/creatures/prehistoric-02_adult.webp` | `2c4f5eb0ea5533aed7fc77e2af910e5eadd6c24741f436720340aa0c6584755c` | `9ce68b92b97585ce517007ca42f89c0e49db5875dc7e647a636fafd76aeebcfc` |
| `prehistoric-02_young` / `assets/creatures/prehistoric-02_young.webp` | `569eca4dd2a65dd2921f08cf43e84f25a6d27e0a82a268620f3b8045d7b38507` | `77b129591620c10848970ece39e671a3ac6f8788b4d81c77f60e1c026210fed2` |
| `prehistoric-03_adult` / `assets/creatures/prehistoric-03_adult.webp` | `c3784e06405323a4c6b109b151d75557ad5977c79dc6f58202b7af128e2b24e5` | `02a5f6e03bc2dc32a8e0632e9e4ddba94a2a528912a97e8ed64f1977d8417c67` |
| `prehistoric-03_young` / `assets/creatures/prehistoric-03_young.webp` | `8c4bfd5c30c947c2886e7e5ab73d2df9649428173ef5e56103e5d58c12464276` | `641b6e87436e69c00e8566780d76d412a280317af143f2ec07ad59e40bef3f24` |
| `prehistoric-04_adult` / `assets/creatures/prehistoric-04_adult.webp` | `6da67c5be28db3fac5049112cbb6ced98828526dfbab57ce318a086896743b8f` | `4d4ab0fb404a120227f50f582287b2c3128a179d140dbf8f07f59ca84815797c` |
| `prehistoric-05_adult` / `assets/creatures/prehistoric-05_adult.webp` | `32295747ed22a921ee347110e26d93b400e6256d79f17f42e14fd68c684f3b6d` | `413bcbe9f0d5142488becb5c2bbb77a83bdc12d7caec63ebc477d0ef1a7785c8` |
| `prehistoric-05_young` / `assets/creatures/prehistoric-05_young.webp` | `7bcf015e1beb4b8549ea356f6aba72f9b0ff49e9724c31689f37ee55c4583f2c` | `618e68a0bd2d5f39964449cb627d38d55583a72e9512ebbb24efc9d73fe33126` |
| `prehistoric-06_adult` / `assets/creatures/prehistoric-06_adult.webp` | `bd9feefa9c517ab82ad7b2af9e0f9c56972172457d77cd683d1f2e066b017993` | `6be3c2e785bf4f84aef17cc9415d5f9ba40f517e79854b61914cf5b4926590a9` |
| `prehistoric-07_adult` / `assets/creatures/prehistoric-07_adult.webp` | `89a9f322debf797bc040590d28b0292db4458d090203b20d1c1b43c0f7b42ff5` | `fdfd6ff67fc9a437e9ad0f459826a76f9814587e90a8fa72364c501099b27b08` |
| `prehistoric-07_young` / `assets/creatures/prehistoric-07_young.webp` | `f49106a284e533dcc8a665fad62a9eb89b19cd24fc8275bdd30aa4b165d2a847` | `a59db572c0dfaaac73563bb17319c5fc6a8ac01e4337e456a9d942a35ab3f350` |
| `prehistoric-08_adult` / `assets/creatures/prehistoric-08_adult.webp` | `e195309f9210b16c514ff1f3d02c95127eec1c91ce7aa9bcb62012ee23971df7` | `797225017b7d1d27844d24d7dc3b164e342ef3666a1658ddfc2825e10148b1a3` |
| `prehistoric-08_young` / `assets/creatures/prehistoric-08_young.webp` | `1d5348d0516352c8cf88b158844c495a70d5f223b0234cc1416d0969b3964306` | `d5df0915150acb2f93cbb4f28bb2058b383dca156a0ee0f612d984536728e6b8` |
| `prehistoric-09_adult` / `assets/creatures/prehistoric-09_adult.webp` | `bf53d74f5d3b7d787a74030b355b2332c66686dee60e31f7d897650316508a77` | `5f62c99184e291306e49a1bcb7a44f507c4506bb5f0550d5e48df3bd767f2c5d` |
| `prehistoric-09_young` / `assets/creatures/prehistoric-09_young.webp` | `8c2fedaad0893107f0fa0c169cd771449c7be3311331f112b3024e014b025d01` | `b9d4f9df556e518f2c901c729c98ae0e56f9602ed35792bffeee31ad2c5dc5fa` |
| `prehistoric-10_adult` / `assets/creatures/prehistoric-10_adult.webp` | `ee766168e24d097575393f096fca0bf08353846495e97b06384fd16f31f67aec` | `18b39d361f8ae654897799463d23626a7952c5b115356307adbbd646f6f3c3aa` |
| `prehistoric-10_young` / `assets/creatures/prehistoric-10_young.webp` | `f1d8743dffff3d30258e25d08387782b8b2b1eda7f56dd29e7b4e66f792eb8ce` | `4540516f0d4b0c0013a7b9f706c3c6a92231cc895da5fe37bea7970e1107c9e5` |
| `prehistoric-11_adult` / `assets/creatures/prehistoric-11_adult.webp` | `e7514bd7e36a1e8ce4a86ca18bc9e8eb0541a69a5103b39b86d238e44ad8c9d9` | `b7239772f074dcaf2e55ee91ae72f49949f25bca7000ea9f3e7e941bc12cd242` |
| `prehistoric-11_young` / `assets/creatures/prehistoric-11_young.webp` | `6cc47d518a97e185a759b2814449b347fc15fc8482b410930ca1cc6613fdec38` | `0e1793418615c82a831583caf080ecaf54763362ea3cc80d4e359c171c2078c1` |
| `prehistoric-12_adult` / `assets/creatures/prehistoric-12_adult.webp` | `19b51c8a08e6da95003c16824b026f65492ffb4fbd1522d9ca3905e97e00521d` | `79bf857a7d02c95f11d6ca1c7f1dd46dcf8418ba0136949f90ecd636c1f0abfc` |
| `prehistoric-12_young` / `assets/creatures/prehistoric-12_young.webp` | `093c8e2afdef006f83b6776298cf5f7ef6605f831c2b82b96df24957bf7397b4` | `eaa55cbc78f684045a60fbef6116351dd49c79b11165d83d4bc798b95df1be29` |
| `fantasy-01_adult` / `assets/creatures/fantasy-01_adult.webp` | `5c54e6d5a19c0cbf162ef0db051b16888076e344fe29670a537e7d7628ba936e` | `943f153938adc37bbf63342ed8921bc9554eb7fdd7a1971869ee498aa70934a4` |
| `fantasy-01_young` / `assets/creatures/fantasy-01_young.webp` | `7b67bd54da2786b8747bbe582b620056a7e25c1c0a984de533159ff388aeaa17` | `2dbcdcf3139b3e9341fc357007b3cd415fae2ed4951dfc5116b57be064be4ce7` |
| `fantasy-02_adult` / `assets/creatures/fantasy-02_adult.webp` | `c978a47e8cbc0454831098faafe7c84b5980bad3a99279b7adeecb9b78d9f578` | `c4c960f2e12e21c9647fe933aa36271f0f3a64be3daaa453019edb1c09194c1c` |
| `fantasy-02_young` / `assets/creatures/fantasy-02_young.webp` | `949020f4569027330b8aa9a41d090edcf70e94fe8333b0a29931dada009d7665` | `e7ec355799411a7f22c150492f8e9256dd5fcaf4c22312e7984d9b3cebb51c55` |
| `fantasy-03_adult` / `assets/creatures/fantasy-03_adult.webp` | `7ad4ec34d82b3548c8e7d1ef0b33bd036f5451fb227a285911652bcb383926d8` | `f65d125e0a20b83dea18bfed8b4285cbe9cc11726987fb481a73607b57dea00f` |
| `fantasy-03_young` / `assets/creatures/fantasy-03_young.webp` | `94e86052b3a415e8f90f9a0a293e8e0c2633022fe3857cf8784927a527888150` | `d6c416c9823ca52ec0a513b2c0a491095df4dd10935d4860440966f624d66bff` |
| `fantasy-04_adult` / `assets/creatures/fantasy-04_adult.webp` | `5a7d6744b91c93bf354359eb18276cc7df5b1939aa6aa4390d7f9ea9a88a8dbd` | `563be53ac39e7cb567899ba7f7dd9d4063b9aa1ca8e65a38ad07e07761b23ae7` |
| `fantasy-04_young` / `assets/creatures/fantasy-04_young.webp` | `69d98d1e3ea5000d9ccddbc25017f5a7ee3dda0f4f4a1fb872f19ab36d92b53e` | `964896014a9accd81cdcb78d68238148b57a600903108914e24a586e37d8189e` |
| `fantasy-05_adult` / `assets/creatures/fantasy-05_adult.webp` | `b2c3b6eeb5dcd415d981988a090563290414951e6fd743c2aea64582368be8ef` | `b3dadcb7f6038fca02fe7a726158c3662b9e9744cbd0cdfd55115f59494b0a0f` |
| `fantasy-05_young` / `assets/creatures/fantasy-05_young.webp` | `964ff0e61f4ced788ab58a240be4b456d754c1066e38dbb85dfb7ae40d594e47` | `14b6be1d661783b0586543863692d33a8b28563ce9f12bfb945f6a85d764c92d` |
| `fantasy-06_adult` / `assets/creatures/fantasy-06_adult.webp` | `f3c0403bc4aa7d4ae4b922ada4d63bc8c554270c501fcd574c7ed38cc87f201e` | `45b7addede4a7e19dae780e6e3eb7f16d9b5b4c20398b22e6b6e6ded26adb8ef` |
| `fantasy-07_adult` / `assets/creatures/fantasy-07_adult.webp` | `f2622b7172c2838aa8a2e857002895ab058c89cc1af50e84fca80597ea35cba2` | `5e0793648770aab367ce0b51456b2702614c8c07e1d83eba4d30ff5647f871d1` |
| `fantasy-07_young` / `assets/creatures/fantasy-07_young.webp` | `e6f199d6bbf7362f6db068d77da760c391c63511a4f257450f64d2bf5e747367` | `72de4520090ee57126228a63b50d184544e17766d458e258136f645a3eb445ef` |
| `fantasy-08_adult` / `assets/creatures/fantasy-08_adult.webp` | `7cd55d7df424343902d0f112ec551ef97a9da39b7939c380518cd0669593464f` | `83c8e00196b3c23fb3c7e70553d0d389d2bc10ede79b225d9c51c72883669f88` |
| `fantasy-08_young` / `assets/creatures/fantasy-08_young.webp` | `527821aee993070bf5c657073feb701e07e8a3ef0fd6febb65091db4e0f07782` | `383d9cb60c72044ab76c4588dab682111df0ef99becb60e571f9ab3a099c0930` |
| `fantasy-09_young` / `assets/creatures/fantasy-09_young.webp` | `4be1df1df5261818baa5f78ea58b98ed568bcfc2a277ec2dd6421caf52d30ba5` | `20967b81db98662ea4108773dea3ee97b9f71d4534f5ba2857e1241bb5d8895e` |
| `fantasy-10_adult` / `assets/creatures/fantasy-10_adult.webp` | `c4303ad60910c39f0553db35aa789c17762de2516580a66c52a3b83dacb20a37` | `190b8baabc4efc700af12b89bb947cc15059ee338d27065703dd4a6b7df90161` |
| `fantasy-10_young` / `assets/creatures/fantasy-10_young.webp` | `d51528c58f488c76548f6cc5188d976b0045fadd144d438cb1123471ad1686d9` | `fdc3422563e8fbc94adb6fdcbbc74998bd06cb7c66639a5921e4d3bdce93eb69` |
| `fantasy-11_adult` / `assets/creatures/fantasy-11_adult.webp` | `62c96961e32d97a8daf62901fdcee63602beacee87c9dd6aec72c22d04a7ee50` | `5a6ccfa5907cd8aba049a00a354ad2172a75a8c8b2c0128ac4c63b8d903914e7` |
| `fantasy-11_young` / `assets/creatures/fantasy-11_young.webp` | `67120dc983bbe2cb8c854764137212f9f9570d7b6bcacf995e351f6cf1c0c5a1` | `cf8a97e7df1aa11384aeaad9d738b5b76568edf1353c32e479f5f99f41d59c9f` |
| `fantasy-12_adult` / `assets/creatures/fantasy-12_adult.webp` | `6bf1967b7d6abb80cb171544cfcd6369272699c153f42ed40f81cdc211c07b73` | `9352131b2e86e5cf32e5f06d237c28f36e937e7e6370050a33ba030af98253d2` |
| `fantasy-12_young` / `assets/creatures/fantasy-12_young.webp` | `cb4818a57b3159ad2e3a33c3abc9d0137acd40157e2b7b6b6d9bdb1694b9534c` | `b7e87bf16df0fa9d9ea07d122ebaec4650ea7895b321461c5892e1a5a7bccb19` |
| `bg-ocean` / `assets/creatures/bg-ocean.webp` | `a36de76cbee17d6469f48d5ca2069b14ba60e99324c6be4c687ddd2e9989e386` | `ba8dd496f6d2d750f2cc13bcd5125b7978423c62c53c30d97862007589c39b42` |
| `bg-sky` / `assets/creatures/bg-sky.webp` | `9e1ea1c2a90c80eec99eb197383d724ad11eaf03ef037ea3de99d9c30a3c7256` | `7231592104d688b0866cd9ce61676aff91977f1dd619a37ce4cb72553a0cf8d7` |
| `bg-tech` / `assets/creatures/bg-tech.webp` | `5406a7fa18d536173d9e9e906baf3fe51a0ac7dce41aa884239f4d3a5cff8b01` | `256166dbba004ca258ed74b5baee3b22081566d7a5cfad569542eb7c5212a61d` |
| `bg-prehistoric` / `assets/creatures/bg-prehistoric.webp` | `57b5c0db8431108050c225b6fb65846ce821e2c0a4a54450b4ffadee8527b1a2` | `aff0ac14d9a46ca1709561409b1ec6f0e06d7d014ca0ba8b4ee6612cf991ca36` |
| `bg-fantasy` / `assets/creatures/bg-fantasy.webp` | `0904a3ad49b525eaa16307786be815447f590b0dc1eae99daecdde6de7db105d` | `560f957f7751dd0097b1aeee1efab235dc419a00c743791fc2b8241fc8f3bbe2` |
| `land-tree` / `assets/creatures/land-tree.webp` | `2bd1d1659c6c6b092e11d0518fbd89435ec5230fc9e21ef147ff74b78c2f1e55` | `385a9beb59c52acb77578cd02afead22c9a3bee55cdf5d3d91f5bba13852da0a` |
| `land-bush` / `assets/creatures/land-bush.webp` | `aeacd2f1b08559ca74c3431765e4955071bd820e9a78ea28b23fc0fa4756ec84` | `da053bf5b82bdb84eae2e6eb4b45aa7cd354eedad73bf0083293dbb997cb7ac0` |
| `land-rock` / `assets/creatures/land-rock.webp` | `92c706fd3de6911bb2fdbafb2074daa2581985b66e2804884865b6b94abcc31d` | `06fcafb358d5fa6bcedac99fb7f5615fcda22d51ce26d681e83084ba4300049a` |
| `land-sign` / `assets/creatures/land-sign.webp` | `eab6ed8b132548211397711cb20a61a693213d438080949c97564f7e2ce1d769` | `728f025f34f615e11afe64fff320801b80beb610e77484f300a38afd0ed62a32` |
| `land-grass` / `assets/creatures/land-grass.webp` | `c3ede72c0f3bbd1dc0e746861f9e506db49d2fd6aefef51c5acb1aee02a8426c` | `6f44ce6243abfdf172dc7aaef317ae56fdaa8762ea741abc7777aa186ba9a285` |
| `ocean-coral` / `assets/creatures/ocean-coral.webp` | `90819a6174002645b520beef50a1b08e434e200d9dbeaae727b58a5de3146a54` | `cf8e4a6009cbcf70830160ec33982a2bb9bc082be55f89a68c792dd5b8b48663` |
| `ocean-kelp` / `assets/creatures/ocean-kelp.webp` | `1f1e186dfd328f3467e1b6c78f17ac26f5b62d8186bc9fd40c79ef38bd8bf246` | `838ac46061ebf968bc0e083c4d62bc3c1e66a367066266c8bf8d542e21e0c23c` |
| `ocean-rock` / `assets/creatures/ocean-rock.webp` | `2f43576240e05ac2380513fe161f041627baafdd053b8bffd00cb45cfe1c2f0a` | `f3a2867a72cfff3eae1e9fad158a2c5aa95508953dd2596e588fa5097be26a4e` |
| `ocean-anchor` / `assets/creatures/ocean-anchor.webp` | `cd26e973c8ec19ca7e30be1c15e931041e1a055798cc12237b22b0fbfc15c2f7` | `7ec961737f7533d6d60287d93e73874ff27a24dc72a64d3a754edc525f2e07bd` |
| `ocean-seagrass` / `assets/creatures/ocean-seagrass.webp` | `f3df096afad7343adc393c1054ccd8060f7e80dc265f3cb260ededc0f8367c60` | `df265ecc17f9d9a4841be2c1ce687d5e634c7deff77ba12696163c860615a5cf` |
| `sky-cloud` / `assets/creatures/sky-cloud.webp` | `b88e67ed2ff96ba357d3882d2af767f2040eecde7098109c0989c6805af855b2` | `cb9482ca4923ed81b872051f710632cf53d65b5d13cf09fc2e331623ef63b13c` |
| `sky-island` / `assets/creatures/sky-island.webp` | `04beab7bf5bccb99044d4b247c7e12ce525d8440514c406fcaa7cde04f8921be` | `a3a4d2ae4784fda67444fc9d921018deec0f27b5c0296dbc7cea9c777153e49c` |
| `sky-balloon` / `assets/creatures/sky-balloon.webp` | `776e7135dab66290b7a9cadcb72295a1b2f05bef540af95ed455d272f4a4bfb6` | `f21028013fa1f8477459b934fb6c12049a8cb30c14fc340634e87368a86deec8` |
| `sky-cloud2` / `assets/creatures/sky-cloud2.webp` | `4480ab668333f6bcdcd80fc093e673b15387ad244de8bbd24dfebdf227f9bd0a` | `c42fd996e77927d43ff2ef66e6af6a41840cc9df3420b7d472d47f2e187665c1` |
| `tech-crates` / `assets/creatures/tech-crates.webp` | `725c19a4e2c5ec3c037ebcadde76297b559bce1f3528a3d49d6cb8cc56857ed7` | `6fc93591edbf7838a99dce762e959448de0119ebf44070746d3e9e245a70e57b` |
| `tech-lamp` / `assets/creatures/tech-lamp.webp` | `cb946112eaa99bce3f0879840ef4d8638dac59316d9bc4946d32b0c802aeb9e5` | `b4bac92e6d32965a04bfb2d06dbabf54de53abbf55fa80568a2336c6afcff724` |
| `tech-charger` / `assets/creatures/tech-charger.webp` | `65b1df87503fbebf025a4a792324ebe1ff04144eb040f6330164ab49ce254a7d` | `9eb4ecea076530d81e84c413748db03735af3a80b91f6cd675a28867ce7c8845` |
| `tech-holo` / `assets/creatures/tech-holo.webp` | `eeed179c7d5ded2b010bed3592cc9c45abe026ed880f21b72b67a73d44cc2979` | `fe81002d4611b70fa1e0c96b99adbf13421dccccf6608b1f118ba7a351627d74` |
| `tech-antenna` / `assets/creatures/tech-antenna.webp` | `3f0a8e458a40c368a9265d91a033221acc19e3fd46b0027a2e20e6f10ef7a8d7` | `4c5c1824eaf2653c8da4fc3d33d3ecea5174738238868aaca922ee8961830be7` |
| `pre-fern` / `assets/creatures/pre-fern.webp` | `b01a174dc2616a0b16e0972ec7eb35cf6dbbe07f6441b7a4ee28f23c5a02b019` | `03b52e6896f696f3aa9d4f3986cda753329432cc67f4dd89bbbd8cdafcda0dbf` |
| `pre-cycad` / `assets/creatures/pre-cycad.webp` | `3bcba95565b29b379e2fe224bd85f40847e9f46ced491689c0d09a4773f3086b` | `84996b978aebbf065edd46cb116df40e1d88d33fc0babc4959a20b2bd3c48c9d` |
| `pre-fossil` / `assets/creatures/pre-fossil.webp` | `b5907925dacf71f3a51ec465b5bba5f4304932e67d9ecedd299616d8440c233c` | `489d083630871010ecb8c1a747173faa54acc729e5df4b49ec8d9270d89213ee` |
| `pre-boulder` / `assets/creatures/pre-boulder.webp` | `40b4a97f2c4a5b21cfe5116a8fa8d895350bbc40c309c74f4829aa34838e18d6` | `9de9159bb65dd8a619667124f7fd7cfb96893a243df9d3c38f508a114960cde6` |
| `pre-horsetail` / `assets/creatures/pre-horsetail.webp` | `607816118e516895b5ef77f4f557a41bae4f109f947b5b5c812d27cb6960828c` | `e5c1a50ecf9be9756be05e3ec94f9c5f502f9aee535781dc3849ccec2da9202a` |
| `fan-mushroom` / `assets/creatures/fan-mushroom.webp` | `47bbc8986b2c2a9a8025db1b8841b660a9d6937c7c4a24ac5d60bf8ab1e9e62e` | `99b3478fc27f21ca9850437df7d3dd5f4c58e59071a377d891621f2d29d0b28b` |
| `fan-crystal` / `assets/creatures/fan-crystal.webp` | `01f6e8105aead8d5facd10d9bab1c01736647f2e047fa1917fb158c20c282ab8` | `26db8a59704a531ae79510c5861acffd8c6e946a55251fa9c6f1833adf51264f` |
| `fan-runestone` / `assets/creatures/fan-runestone.webp` | `cdae90266c7873184847decf68ea71edeb8c169e36d3543dc0cad50bd22619b6` | `05a4927bdaa7b7278caa61274652d1fe8f81d76530ceab9772294acb35f02324` |
| `fan-flower` / `assets/creatures/fan-flower.webp` | `999adc07ba39ab24b89be5db3e2787a2edc9677e842fdfdc5c7972c8079e10e6` | `b3c753b1c790618d1c426ec7c044385af63b5a1a184b9080885a979c97bed8be` |
| `ms-1` / `assets/creatures/ms-1.webp` | `e5f51336b7fca4cc1852dc58849275bb70f9d8f6c7abec636ad959e385e84170` | `f67db7e6a257a716fc0050af471f205b1f8ab51e6cd772839814fe5bc0754f0c` |
| `ms-3` / `assets/creatures/ms-3.webp` | `d3a0cf626bc91e19b7b995282fdfb573de6ff1104ed38591ef98a313e5e7f0cb` | `4130eb30fb67c7eb22a939cb69e91f8b908c19ab633f24ae086aed01dccc61c6` |
| `ms-4` / `assets/creatures/ms-4.webp` | `6dd6f701a45a80128720ec68269af727816671c221f0930489cb1ed9a61ada96` | `4b9c11fbce779488a56f160d5ee653e9c27184931085ab1a171e0017293e6cc5` |
| `ms-5` / `assets/creatures/ms-5.webp` | `bb9278e1e5897881d9e78800cec8a6fa2f601125ff2bac0b46c114013d78ee48` | `875cde3c9f308c3d2d700acbb6c730d6e4b2ede88bdd474d17ddef97f735b154` |
| `ms-6` / `assets/creatures/ms-6.webp` | `2d8309f9d284ed311fc8a87ea88d1307ee054e6dc09aad7919c51116e18bb2d1` | `7ba0905b1886a894781130025309c62fccc463d65330022bb170c54de5c9a571` |

## Chief-approved blocking-checklist reprocess — 11 items, 2026-12-08

The 11 conditionally approved items from the `promotionReprocessChecklist` (`chief-on-behalf-of-user`, 2026-12-07) were reprocessed from their **reviewed original PNGs** with no regeneration and no change to shape or design. The checklist fixes are cutout gaps restored, semi-transparency replaced with a solid green-connected matte, lantern cores refilled, floor shadow removed, and the body of `prehistoric-04_young`/`prehistoric-06_young` graded back to the adult warm brown. The exact per-item operations and boxes are in `art/workflows/reprocess-blocking-20261208.json`, and `python scripts/art-reprocess.py --art-root <art workspace>` recomputes every production file from its raw PNG (byte-identical). The before/after review sheet shows the pre-fix defects, so it stays local in gitignored `art/raw/reprocess-20261208/` and is not published. Models and licences are the same as above (**Apache-2.0**).

| Key / production file | Original PNG SHA-256 | Production WebP SHA-256 |
|---|---|---|
| `sky-11_young` / `assets/creatures/sky-11_young.webp` | `5c4b36f516b4db0744637467b4bc2a08321bea76bdb68989884e00b864459efd` | `264b338f2d0bfd7a03bb2eede20b34f78c08b1c784132cb349c950ac73314b54` |
| `fan-lantern` / `assets/creatures/fan-lantern.webp` | `02f7767103f69673ae668e65ce063ed8dd307d35c31dbdab7b706eaa76e9c1a0` | `8173775655d8792a27e7ab0873b29be85b3b85e18a53c08fff5655ad7f0606c4` |
| `land-10_young` / `assets/creatures/land-10_young.webp` | `6a445d2ab0144d9fbf58172147a7f678eab9a369bfecc0d0e4a13d325e2460d8` | `260f87ef95b637f8dbbfb2bfc5031f60ed65c5b20cbe307bb15e6bf472b97d57` |
| `sky-03_adult` / `assets/creatures/sky-03_adult.webp` | `d95c76857e3336aa2d5d018bc99fb6468f14e475bfd47a40a57d680dc3b8796b` | `100c2f91fc546c835f7366e0f2ffab12be59c35e827fbeaa2e8d701a304a489e` |
| `tech-02_young` / `assets/creatures/tech-02_young.webp` | `8d1367f020f05313e0489c2f61e4cddc41910a85ebcfb5e99314835cd461faef` | `041afc91ae744945bdf5a936bc32a82e8d4e92b1d3fc42947f7fb49073377efa` |
| `ms-2` / `assets/creatures/ms-2.webp` | `dfe949d266ac85662fb329071f130573f2ee23fe8c80476db1fa38ca0a57d414` | `cdab36e736a18d0ec2803c57a15f1361fd2a1b3f27f9e0a77e7811d1494645c0` |
| `ocean-03_young` / `assets/creatures/ocean-03_young.webp` | `206ddcd09c4daaac132bb4b13764cf8bf6f9c56807ae7652afb35ac5b0606e82` | `52a42a5f9dc55a4ac94e723af7f3777f0e9612c7f17f389231f33d82778d7ca5` |
| `fantasy-09_adult` / `assets/creatures/fantasy-09_adult.webp` | `e1713d95575efb0281f0215c60d63caf07958731480c190674941f01cafac67d` | `c7fa296d1ee47f8155b7453d9ca16c49f13b00890cdd4485a0f974674cd98e84` |
| `fantasy-06_young` / `assets/creatures/fantasy-06_young.webp` | `4efce7edb38eb98bd7e37746a243c02676cc6049266a6587df9067fc15c5e4b0` | `41aa152587b23a0865523f1a7154b6b9f65c6013741709bf86d8f88403c62752` |
| `prehistoric-04_young` / `assets/creatures/prehistoric-04_young.webp` | `ca7ef1ffe669b7c0132db6003088ef7f65190ab2b6caf2d74cbb06572293e3b8` | `031fb73f79b67bc2bf43360ce8fc75d7ce1ad790aa547d6e544f26c2c9eae652` |
| `prehistoric-06_young` / `assets/creatures/prehistoric-06_young.webp` | `15f7d9884886cb69d2dce56cadff219566e235d1710c2e00a956c8ff3b572d9e` | `2b916b42ef9e33c229eab0f6be58518bb944a355342b75c457dbc5ad11d2f229` |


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
| three.js r188 (core build, GLTFLoader, SkeletonUtils, BufferGeometryUtils, OrbitControls, RoomEnvironment) | `src/vendor/three/` | Official three.js release files, bundled 2027-01-02 for the batch E 3D characters. Only change: `from 'three'` in the five example modules rewritten to a relative path (no import map or build step). | MIT, © 2010-2026 three.js authors, see `src/vendor/three/LICENSE`. |
| meshoptimizer 1.3 decoder | `src/vendor/meshoptimizer/meshopt_decoder.module.js` | Official release file, unchanged; decodes `EXT_meshopt_compression` in the 3D models (uses WebAssembly). | MIT, © 2016-2026 Arseny Kapoulkine, see `src/vendor/meshoptimizer/LICENSE`. |
