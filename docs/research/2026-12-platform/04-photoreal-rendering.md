# Research 4 — Photorealistic Full-HD kitchen renders as a paid feature

Date: 2026-12-11. Scope: produce 1920×1080 (and optionally 4K) photoreal stills of a kitchen designed in the
Lemnaria three.js configurator, from several camera angles, sold per image or per pack.

## Evidence labels used throughout

- **[primary]** — read on the vendor's own page, docs, repository or the npm registry during this research.
- **[secondary]** — a third-party page (aggregator, blog, benchmark site) reproduces the figure; not confirmed at source.
- **[repo]** — checked in this repository at HEAD of `claude/white-label-multi-org-eab8d1`.
- **[estimate]** — my arithmetic or engineering judgement, with the derivation shown. **No per-frame render time in this
  report was measured on this project's scene.** Section 8 is a short benchmark recipe that turns the estimates into
  measurements; run it before setting a price.

Prices are USD unless stated; vendor prices move often (Modal changed rates on 2026-12-02 per a secondary source),
so re-check on the day you commit.

---

## 0. Executive summary

| Path | Quality | Turnaround (1080p) | Marginal cost / 1080p image | Ops complexity | Verdict |
|---|---|---|---|---|---|
| A. In-browser path tracing (three-gpu-pathtracer, WebGPU) | Good–very good on desktop | 20 s – several min, depends on the user's GPU [estimate] | ~$0 to you | Low infra, **high integration** (three.js upgrade + WebGPU) | Great as a free "preview" tier; poor as a *paid* product (quality and time vary by device; phones weak) |
| B. Server Blender Cycles (glTF → Cycles + OptiX denoise) on serverless GPU | Very good, deterministic, colour-faithful | 30–90 s warm + 10–40 s cold [estimate] | **~$0.01–0.03** (L4 on Modal) [estimate] | Medium: a Blender worker image + material mapping | **MVP recommendation** |
| C. AI enhancement (raster + depth/edge → FLUX depth/Kontext, etc.) | Gorgeous, but drifts | 5–20 s | **~$0.05–0.30** (fal / Magnific) [primary prices, estimate of usage] | Low infra; **high correctness risk** | Not as the sole path: the customer orders the laminate they saw |
| D. Hybrid: Cycles base + AI detail upscale to 4K | Best | 1–3 min | ~$0.12–0.25 per 4K image [estimate] | Medium-high | **v2 recommendation** (with a colour-fidelity gate) |

Key counter-intuitive finding: **the AI path is not cheaper per image than Cycles.** One L4-minute on Modal costs
≈ $0.012–0.018, while a single FLUX.1 [pro] depth call at Full-HD bills ≈ $0.10–0.15. The AI path's savings are in
engineering (no Blender pipeline, no material mapping), not in compute — and it buys that with geometry and colour
drift that a configurator cannot afford.

**MVP:** Blender Cycles 4.5 LTS / 5.x headless on Modal L4 (scale-to-zero), glTF exported by the existing deterministic
builders + a render manifest, 4 automatic camera presets × 2 lighting presets, 128 spp + OptiX denoise, results in
R2 (EU) keyed by a full render hash, credits reserved → captured on success → released on failure.
Cost ≈ **$0.02–0.04 per Full-HD image all-in** [estimate]; turnaround ≈ **1–2 min for a 4-angle pack**.
Price: **1 credit = 1 Full-HD image, sold at ~€0.60–0.80 per credit** (in packs, to amortise card fees) → gross margin > 90 %.

**v2:** same pipeline at 256 spp on L40S, plus optional 4K via a generative detail upscaler constrained by the Cycles
image, a material-ID colour gate, more presets (evening/interior lights, close-ups with DOF), and a free
in-browser path-traced preview so users choose angles before paying. Cost ≈ **$0.06–0.10 per native-4K image, $0.15–0.30 with AI detail upscale**;
sell 4K at **3–4 credits (≈ €1.80–3.20)**.

---

## 1. In-browser path tracing

### 1.1 three-gpu-pathtracer (gkjohnson) — state in December 2026

- **It is now a WebGPU path tracer.** Releases [primary, https://github.com/gkjohnson/three-gpu-pathtracer/releases]:
  - v0.0.25 (28 Sep 2026) introduced `three-gpu-pathtracer/webgpu`, raised the minimum three.js to r185 and
    deprecated `WebGLPathTracer`.
  - v0.0.28 (2 Nov) added worker BVH builds, `complete`/`progress` events, adaptive frame budget, subsurface
    scattering; requires three.js r187.
  - v0.0.29 (3 Dec) **removed the WebGL path tracer**, added bump maps, emissive light sampling, node
    material/MaterialX, `renderTo`, R3F components.
  - v0.0.31 (9 Dec 2026) is latest. npm registry: `three-gpu-pathtracer@0.0.31`, licence **MIT**, peer deps
    `three >=0.187.0`, `three-mesh-bvh >=0.10.1`, `react ^19`, `@react-three/fiber ^9` [primary, registry.npmjs.org].
- **Maturity:** the README states the WebGPU tracer "is not yet stable" and that the three-mesh-bvh version should be
  pinned [primary, README]. The API changed in four releases in ten weeks. Treat as beta.
- **Consequence for this repo [repo]:** `apps/web` and `packages/three-adapter` pin `three@0.184.0` and use
  `THREE.WebGLRenderer` (`packages/three-adapter/src/stage.ts`, `apps/web/src/scene/scene-capture-registration.ts`).
  Using the current tracer requires **upgrading three to ≥ r187 and running the tracer on a `WebGPURenderer`**. The
  path-tracing pass can use its own offscreen `WebGPURenderer` fed with the same scene graph, so the interactive
  editor need not migrate at once [estimate]. The only no-upgrade option is pinning v0.0.24 (deprecated WebGL tracer,
  min r180) — a dead end.
- **API that matters for stills** [primary, `src/webgpu/API.md`]: `maxSamples`, `maxBounces` (15), `renderScale`,
  `stableNoise` (same camera → same image, good for caching), `renderTo(target, { output: 'beauty' })`,
  `complete` and `progress` events, `getSampleCountsAsync()` (returns `samplesPerSecond`), `setDenoiser`,
  `setUpscaler`, `Material.matte`, `RectAreaLight.isCircular`, `SpotLight.radius`. Supports
  `MeshStandardMaterial` and `MeshPhysicalMaterial` (README), plus TSL node materials with listed limits.
- **Denoising:** `OIDNDenoiser` wraps **`oidn-webgpu`** (MIT, v0.7.1 published 2026-12-10, by pissang) — Intel Open
  Image Denoise's UNet run on WebGPU, **not WASM** [primary, registry + `example/denoise.js`]. You must host the `.tza`
  weights yourself; the OIDN weights repo is **Apache-2.0** [primary, https://github.com/RenderKit/oidn-weights].
  Uses albedo/normal aux buffers; `_small` vs `_large` weights trade quality vs download/tile cost. The demo also
  shows **FSR1 upscaling** (`@pmndrs/upscaler`) from `renderScale 0.5`.
- **Full-HD sample times:** no published numbers found. [estimate, no benchmark basis] For a kitchen of a few hundred thousand
  triangles with an HDRI through a window, a mid-range desktop GPU (RTX 3060/4060 class) should reach 64–128 spp at 1080p in roughly 20–120 s, which with OIDN is presentable. Interiors lit mainly through
  a window converge slowly; expect the low end to need emissive "portal"-style fill lights. **Measure** with
  `getSampleCountsAsync().samplesPerSecond` (section 8).
- **Mobile:** WebGPU now ships in all major browsers including Safari [secondary/search snippet,
  https://web.dev/blog/webgpu-supported-major-browsers]. Feasible but unattractive for a *paid* render: phone GPUs
  are ~10–50× slower than a desktop dGPU [estimate], thermals throttle, iOS suspends background tabs, and memory is
  tight for BVH + textures. Fine as a "progressive preview while you look" feature.

### 1.2 Headless server-side browser path tracing

Possible: Chromium documents GPU use in headless Chrome on Linux with NVIDIA GPUs (`--headless=new`,
`--use-angle=vulkan`, `--enable-features=Vulkan`, `--enable-unsafe-webgpu`, verify with `chrome://gpu`)
[primary, https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/server-side-headless-linux-chrome-with-gpus.md;
https://developer.chrome.com/blog/supercharge-web-ai-testing]. Attraction: **pixel parity with the in-app preview**
and no material translation. Drawbacks [estimate]: a beta tracer under a flag-driven headless WebGPU stack is two
fragile layers; driver/Vulkan setup in serverless containers is finicky; a GPU path tracer in a browser is slower
and less featureful than Cycles on the same card. Keep as a fallback if the glTF→Blender material mapping proves
too lossy.

### 1.3 three.js WebGPURenderer and other WebGPU tracers

- three.js itself does not ship a path tracer; its focus is `WebGPURenderer` [primary,
  https://threejs.org/manual/en/webgpurenderer]. Path tracing comes from add-ons.
- **Rayzee** — a separate WebGPU path-tracing engine on three.js (≥ 0.183), reads PBR properties into its own
  buffers, needs an env map for indirect light [secondary, https://cdn.jsdelivr.net/npm/rayzee@7.15.0/README.md].
  Licence not verified. Less established than gkjohnson's project.

**Verdict A:** zero marginal cost and good on desktops, but: forced three.js/WebGPU upgrade of a beta dependency,
device-dependent quality/time, and you cannot honestly *charge* for a render whose quality depends on the buyer's
laptop. Use it in v2 as a free preview / angle chooser.

---

## 2. Server-side offline renderers

### 2.1 Blender Cycles headless — the recommended engine

**Why:** mature (GPL, free), deterministic, OptiX/OIDN denoising built in, AgX colour management, excellent glTF
importer, Python API for everything, runs `blender -b` without a display (Cycles GPU rendering does not need an
X/EGL context; only EEVEE does) [primary, https://projects.blender.org/blender/blender/issues/77339].
OptiX needs compute capability ≥ 5.0 and a recent driver (manual says ≥ 535) [primary,
https://docs.blender.org/manual/en/5.0/render/cycles/gpu_rendering.html]; a third-party guide cites ≥ 575 for newer
builds [secondary, https://massivegrid.com/blog/blender-rendering-gpu-server/]. Pin the Blender version (4.5 LTS or a
5.x) in the image.

**Container reality check [primary, https://modal.com/docs/examples/blender_video]:** Modal's own Blender example
installs `bpy==4.5.0` from pip on `debian_slim`, renders on **L40S** with `compute_device_type = "CUDA"` (not OptiX),
and reports ~6 s latency per 1080p frame for its (simple) scene — sample count not stated. **Risk:** OptiX inside
containers needs the driver's OptiX library exposed (NVIDIA "graphics" driver capability); this is not documented
for Modal. **MVP must ship with a CUDA + OIDN-denoise fallback** and treat OptiX as an optimisation to verify in
the benchmark (section 8).

**Licence:** Blender is GPL; running it as a server-side service is not distribution, and Blender's licence page
is widely reported to state that output (renders) belongs to the user [inference; page not fetched —
https://www.blender.org/about/license/]. If you ever
ship modified Blender binaries to others, GPL obligations apply.

**Pipeline:**
1. **On the server**, from the *stored* design revision, run the same deterministic builders in a Node function and
   export with `GLTFExporter` → `.glb`; store it under the design-revision hash. Do **not** accept a client-uploaded
   `.glb`: cache and billing are keyed by the revision hash, and client-supplied geometry would let one hash map to
   arbitrary content (cache poisoning). Because textures resolve by material name inside Blender (below), the export
   only needs geometry, UVs and material names, which Node can produce without a canvas [inference — verify the
   builders and `GLTFExporter` run in Node without DOM/canvas, or use a headless-gl/`node-canvas` shim].
2. Alongside, send a **render manifest** (JSON): camera presets, lighting preset, resolution, spp, material
   overrides keyed by stable material names, pipeline version.
3. The worker runs `blender -b --factory-startup --python render.py -- manifest.json`:
   `bpy.ops.import_scene.gltf(...)`, apply material library overrides, add HDRI world + sun, set cameras,
   `cycles.device='GPU'`, OptiX, `samples=128`, adaptive sampling, `use_denoising=True`
   (`denoiser='OPTIX'` or `'OPENIMAGEDENOISE'`), AgX view transform, render each camera, write
   PNG/EXR → convert to AVIF/WebP + JPEG.

**Material mapping (MeshStandard/Physical → Principled BSDF):**
- glTF core metal/rough maps directly onto Principled BSDF on import, and the importer handles "some extension
  materials" [secondary/search snippet of
  https://docs.blender.org/manual/en/latest/addons/import_export/scene_gltf2.html]; that clearcoat and transmission
  import onto the matching Principled inputs is [inference — check the manual's Extensions section]. three's `GLTFExporter` writes `MeshPhysicalMaterial` features as
  `KHR_materials_*` extensions [inference from three.js docs; verify the exact list for r184/r187].
- **Pitfalls to plan for** [estimate]:
  - Runtime/canvas textures must be exported as images (exporter does this) — keep wood grain textures as real
    image files with stable names so Blender can swap them.
  - Texture repeat/rotation must travel as `KHR_texture_transform`.
  - **Sheen/velvet** maps imperfectly (the manual notes sheen models are not fully compatible) — irrelevant for
    kitchens.
  - Light units: three's `physicallyCorrectLights` intensities do not translate 1:1 to Blender watts; do **not**
    export the editor's lights. Light the Blender scene from the manifest's lighting preset instead.
  - Better: give each laminate/worktop/front a stable `material.name` (e.g. `laminate/egger-H1145`) and keep a
    **Blender-side material library** (high-res ambientCG/vendor scans with roughness + normal maps). The glTF
    supplies geometry and UVs; the library supplies realism. The colour must come from the same source swatch
    the configurator shows (one canonical sRGB/albedo per SKU), or renders will disagree with the editor.
- **Alternative considered:** a Blender-Python port of the builders that reads the design JSON directly. More
  control, but duplicates geometry logic in a second language — rejected (DRY; two sources of truth for geometry).

**Speed and cost on serverless GPUs** [estimate unless marked]:

Reference point: one A10 renders Blender's "classroom" interior frame with OptiX in 19.3 s, two A10s in 11.4 s
[secondary, https://blogs.oracle.com/cloud-infrastructure/post/graphics-rendering-nvidia-a10-gpu-oci; sample count
and resolution not stated]. L4 is the same generation of data-centre card with similar FP32 throughput; I assume
L4 ≈ A10 for Cycles (unverified — no L4 Open Data score found; the site returned 403).

| Step | 1080p, 128 spp + denoise | 4K, 128 spp + denoise |
|---|---|---|
| Container cold start (image ~2–3 GB incl. Blender) | 10–40 s | same |
| Blender launch + glTF import + texture load + BVH | 5–15 s | same |
| Render per camera on L4 | 20–60 s | 80–240 s (≈4× pixels) |
| Render per camera on L40S (~2–3× L4) | 8–25 s | 30–100 s |

GPU prices [primary, https://modal.com/pricing, read 2026-12-11]: L4 $0.000206/s ($0.74/h), A10 $0.000275/s,
L40S $0.000553/s, RTX PRO 6000 $0.000942/s; CPU $0.0000131/core/s; memory $0.00000222/GiB/s; Starter plan
includes $30/month of compute; **pinning a region costs 1.15–1.75×** the base price. A secondary source claimed
cold-start time is unbilled on Modal; the pricing page does not say so — assume it is billed.

Per-image arithmetic (Modal, L4 + 4 cores + 16 GiB ≈ $0.000294/s):
- One 1080p image, warm, ~60 s total → **≈ $0.018**. EU-pinned (×1.15–1.75) → $0.02–0.03.
- A 4-angle pack in one container: 15 s setup + 4 × 40 s = 175 s → $0.051 → **≈ $0.013/image**.
- 4K single image ~200 s → **≈ $0.06** (EU ×1.15–1.75 → $0.07–0.10).
- L40S is ~2× the per-second price but ~2–3× faster: **similar cost per image, lower latency** — use it when
  turnaround matters (v2).

Other providers:

| Provider | Rate | Notes |
|---|---|---|
| Modal | L4 $0.74/h, L40S $1.99/h [primary] | Per-second, scale to zero, Python-defined images, `spawn()` gives an async call ID — can replace a separate queue for the MVP [inference]. Best developer experience for this. |
| RunPod Serverless | Flex workers per second, billed from start to stop incl. cold start [primary, https://docs.runpod.io/serverless/pricing]; 4090 flex once $0.00044/s (old blog) [secondary] | FlashBoot reduces cold start; Docker-image based; cheapest consumer GPUs (4090 is ~fast for Cycles). |
| Replicate | L40S $0.000975/s ($3.51/h) [secondary, several sources agree] | ~1.8× Modal; Cog packaging; now part of Cloudflare [secondary]. No advantage for a custom Blender worker. |
| AWS g6.xlarge (1× L4) | $1.006/h on-demand eu-central-1, spot ~$0.36/h [secondary, https://www.doit.com/compute/spot/eu-central-1/g6.xlarge] | Always-on ≈ $735/month; only sensible at steady high volume or with an autoscaling group + SQS. EU residency is easy. |
| vast.ai | RTX 4090 from ~$0.27/h, median ~$0.50/h; serverless billed at instance rate [secondary, https://computeprices.com/providers/vast/gpus/rtx4090] | Cheapest raw compute; community hosts → variable reliability and weaker data guarantees. Fine for batch, risky for paid SLA. |
| Lambda | Hourly VMs, no scale-to-zero serverless [not re-verified] | Over-provisioned for bursty traffic. |

**Render farms** (SheepIt — volunteer, free, public/untrusted nodes and queue latency; GarageFarm/RebusFarm/iRender —
per-GHz-hour or per-GPU-hour billing with manual/portal-driven workflows) are built for animation batches, not
an API returning a still in a minute. **Not suitable** for an interactive paid feature [estimate; pricing not
fetched].

### 2.2 Other engines

- **LuxCoreRender** — unbiased, good caustics; development slowed then restarted (2.10 in May 2025, first stable in
  three years; binaries via PyPI) [secondary, https://www.cgchannel.com/2025/05/luxcorerender-2-10-and-blendluxcore-2-10-have-been-released/].
  Apache-2.0. Smaller community, slower GPU path than Cycles+OptiX for interiors [estimate]. No reason to prefer it.
- **Mitsuba 3** — research/differentiable renderer (BSD-3); excellent physically, but no production material
  library, no glTF-first workflow, no denoiser pipeline. Overkill/underkill.
- **Unreal Engine (Path Tracer / MRQ) / NVIDIA Omniverse (RTX renderer, USD)** — superb quality, but heavy images
  (tens of GB), Windows-leaning tooling, licences/royalty terms to review, and USD/Datasmith conversion. Overkill
  for a kitchen still at this volume.
- **Chaos V-Ray App SDK** — used by home-design products (Threekit's photoreal output historically uses V-Ray)
  [secondary/search snippet, https://www.chaos.com/vray/application-sdk/home-design]; commercial per-seat/per-render licensing via
  sales. Option if a commercial partner is preferred over Blender.
- **Verge3D** — a Blender/3ds Max → WebGL publishing tool with perpetual licences ($290 / $990 / $2,990)
  [secondary, https://www.soft8soft.com/licensing/]. It is a real-time web viewer, **not** an offline photoreal
  renderer — not relevant here.
- **Sketchfab / Vectary-style hosted viewers** — real-time WebGL viewers with screenshot export; I found no
  offline photoreal render API offered by them [not verified — not researched in depth]. Not a fit.
- **Render-as-a-service for configurators:** Threekit "Virtual Photographer" and Roomle (high-res image per
  configuration via REST) exist [secondary/search snippets, https://www.threekit.com/solutions/photorealistic-2d;
  https://www.roomle.com/en/rubens/level-3], but both require their own product modelling platform and enterprise
  contracts; they would not consume your procedural geometry. No public "glTF in, photoreal JPEG out" commodity API
  with transparent per-image pricing was found. Plum Living (a kitchen configurator) precomputes images on a
  rendering server [secondary, https://discourse.threejs.org/t/how-was-plum-living-s-configurator-built-photorealism-performance/81080].

---

## 3. AI-enhanced rendering

### 3.1 Approach

Render a clean raster image from three.js plus control passes at the same camera: **depth**, **normals**,
**edges/canny** (or line render), and **material-ID / segmentation** (flat colour per material via
`scene.overrideMaterial` or per-mesh ID material). Feed into:

| Model / endpoint | Conditioning | Price | Source |
|---|---|---|---|
| FLUX.1 [pro] Depth (fal) | depth | $0.05/MP | [primary, https://fal.ai/models/fal-ai/flux-pro/v1/depth/llms.txt] |
| FLUX.1 [dev] Control LoRA Depth img2img (fal) | depth + init image (strength) | $0.04/MP, **rounded up to the next MP** | [primary, https://fal.ai/models/fal-ai/flux-control-lora-depth/image-to-image] |
| FLUX.1 Kontext [pro] (fal) | instruction edit of a full image | ≈ $0.04/image (~1 MP) | [secondary/fal table] |
| FLUX.2 [pro] edit (fal) | multi-reference edit (≤ 9 refs) | $0.03 first MP + $0.015/extra MP | [secondary, https://fal.ai/models/fal-ai/flux-2-pro/edit/llms.txt] |
| Nano Banana Pro edit (fal) | image + prompt, no ControlNet | $0.15 (1K), $0.30 (4K) | [secondary, fal pricing] |
| Seedream 4 edit (fal) | image + prompt | ≈ $0.03 | [secondary] |
| Magnific creative/precision upscaler (API) | upscale with hallucinated detail | €0.10 (2× of 640×480) – €0.20 (4×), billed by output area | [primary, https://docs.magnific.com/api-reference/image-upscaler-creative/image-upscaler] |

Per Full-HD image (1920×1080 = 2.07 MP): FLUX.1 pro depth ≈ $0.10–0.15 (2–3 MP), FLUX dev depth img2img ≈ $0.12
(rounded to 3 MP). Generating at ~1 MP and upscaling: ≈ $0.04–0.05 + upscale. **Typical all-in: $0.05–0.30 per
image** [estimate].

### 3.2 Evidence on fidelity

Autodesk's APS team ran the same multi-level interior through Flux+ControlNet, Qwen+ControlNet and Nano Banana:
**Flux and Qwen with depth ControlNet kept stairs, railings and layout; Nano Banana produced the most photoreal
image but changed geometry and proportions and added objects** ("no longer your design"); two Flux runs differed
noticeably in material mood [primary, https://aps.autodesk.com/blog/do-you-still-need-controlnet-testing-next-gen-models-viewer-scenes].
BFL markets exactly this use (render + material-ID pass + swatches → photoreal) [primary marketing,
https://bfl.ai/use-cases/ai-rendering] — vendor claim, unverified.

### 3.3 Risks for a configurator

1. **Colour/material drift** — the customer orders the laminate they saw. Any hue shift is a product defect, not
   an aesthetic issue.
2. **Hallucinated geometry** — extra handles, merged doors, changed worktop thickness, invented appliances.
3. **Cross-angle inconsistency** — each view is sampled independently; the oak on view 1 ≠ view 3.
4. **Non-determinism** — retries give different images; hard to cache "the" render.

### 3.4 Constraining techniques

- Low denoise strength (img2img strength ~0.25–0.45) + depth **and** canny ControlNets at high weight; fixed seed
  per design/angle.
- Prompt from structured data ("matte white lacquered slab fronts, Egger H1145 natural bardolino oak worktop"),
  never free text.
- **Inpaint only non-product regions** (walls, floor, window view, props, lighting) using the material-ID mask; keep
  fronts/worktops from the base render or composite them back.
- IP-Adapter / reference-image conditioning with the actual swatch texture per material (FLUX.2 multi-reference
  takes up to 9 refs).
- **Automated colour gate (strongly recommended):** for each material-ID region, compare mean Lab colour of the
  output with the base render; if ΔE2000 > ~3–5 or a region's area changes > x %, reject and retry or fall back to
  the base image. Same for an edge-map IoU check against the canny pass to catch invented geometry.
- Self-hosting FLUX.1 [dev] weights commercially needs a BFL commercial licence; the hosted fal/BFL APIs cover
  commercial use of outputs under their terms [inference — verify the current FLUX.1 [dev] licence and fal ToS].

**Verdict C:** excellent "mood" renders, unacceptable as the only source of a paid, product-accurate image. Use AI
only to add detail on top of a physically correct base (section 4), gated by the colour check.

---

## 4. Hybrid: path-traced base + AI upscale

- Cycles at 1080p, 128–256 spp + OptiX/OIDN denoise is already clean; the hybrid's value is **4K detail** and
  "lived-in" props, not noise removal.
- Honest cost comparison [estimate]: native 4K Cycles on L4 ≈ $0.06–0.10; 1080p Cycles ($0.02) + Magnific 2× creative
  upscale (≈ €0.10–0.20) ≈ $0.13–0.25. **Native 4K is cheaper**; generative upscaling is worth paying for only if it
  visibly improves materials (micro-texture on wood, stone veining). A non-generative upscaler (Real-ESRGAN /
  SeedVR-class self-hosted, or FSR) is ~free but adds no real detail.
- Recommended v2 hybrid: Cycles 1440p/1080p base → **low-creativity** detail upscaler (Magnific "precision" mode or a
  FLUX tile/img2img at strength ≤ 0.3) → colour gate against the Cycles base → fall back to native-4K Cycles if the
  gate fails.

---

## 5. Camera planning, lighting, assets

### 5.1 Automatic viewpoints

The design JSON already knows walls, runs, corners, islands and the room box, so presets can be computed:

| Preset | Placement rule | Lens |
|---|---|---|
| **Hero corner (two-point)** | Stand in the room corner diagonally opposite the longest run (or the L/U corner), eye height 1.55–1.65 m, aim at the centroid of all cabinet bounding boxes; keep camera pitch 0 and frame vertically with **lens shift** so verticals stay vertical. | 18–24 mm (full-frame equiv.) |
| **Front elevation per run** | Perpendicular to each wall run, centred, distance chosen so the run fills ~85 % width; if the room is too small, place the camera *behind the opposite wall* and hide that wall from camera rays (Cycles object `visible_camera = False`) — lighting and reflections stay correct. | 28–35 mm, or orthographic for a "technical" variant |
| **Island / peninsula ¾** | 45° to the island's long axis, 2.5–3.5 m away. | 24–28 mm |
| **Detail close-ups** | Worktop corner + handle, sink/hob area, tall unit with oven: aim at a feature, 0.8–1.2 m away, shallow DOF (f/2.8–4). | 50–85 mm |

Scoring when candidates are generated automatically [estimate]: sample positions on a grid inside the room at eye
height, render a 256-px **material-ID pass** in three.js for each, and score = visible cabinet-front pixels ×
diversity of runs visible − penalties for wall clipping, extreme foreshortening and appliance-only views. Pick the
top N with angular separation ≥ 45°. This runs client-side in milliseconds and lets the user confirm angles
(with a free preview) before spending credits. Camera presets should be part of the design document so the same
angles re-render after edits.

### 5.2 Lighting presets

- **Day:** HDRI (overcast or soft-sun exterior) + sun lamp aligned to the HDRI sun direction, entering through the
  window; exposure fixed per preset; AgX view transform (Blender default since 4.0) and the same tone mapping in
  the three.js preview to reduce surprise.
- **Evening (v2):** dusk HDRI at low strength + interior lights from the design: ceiling spots (IES optional),
  emissive LED strips under wall units, pendant over island. Requires the configurator to model light fixtures, or
  generic placement rules (spots on a grid, strips under every wall run).
- Keep white balance and exposure **fixed per preset** (not auto) so the same laminate looks the same across angles
  and across re-renders.

### 5.3 Asset sources (licences verified)

- **Poly Haven** — HDRIs, textures, models under **CC0**, commercial use allowed, no attribution required
  [primary, https://polyhaven.com/license]. Their ToS forbids scraping and has separate API terms: **vendor the
  chosen HDRIs into your worker image**, do not hotlink.
- **ambientCG** — materials under **CC0 1.0**, commercial use allowed, no attribution required [primary,
  https://docs.ambientcg.com/license/].
- **Vendor swatches** — for laminates/worktops actually sold (Egger, Kronospan, Fenix, etc.), the supplier's own
  high-res scans are the colour authority; check each supplier's terms for use in generated marketing images.
- Props (plants, bowls, stools) from Poly Haven models make the biggest perceived-realism jump per hour of work
  [estimate]. Keep them in a fixed "staging" set so they never cover product surfaces.

---

## 6. Architecture

```
Browser ──POST /api/renders {designRevision, presets[], resolution}──▶ Next.js (Vercel)
   │                                                     │ 1. auth + validate
   │                                                     │ 2. cacheKey per image = sha256(...)
   │                                                     │ 3. TX: insert render_job(s) 'queued' + credit hold
   │                                                     │ 4. upload/locate scene.glb in R2 (by revision hash)
   │                                                     │ 5. dispatch → Modal (spawn) | queue
   │◀── 202 {jobId} ───────────────────────────────────┘
   │
   │  GET /api/renders/:id (poll 2–3 s) or SSE                ┌────────────── GPU worker (Modal L4/L40S) ─────────┐
   │                                                          │ download glb + manifest (signed URLs)              │
   │                                                          │ blender -b ... render N cameras                     │
   │                                                          │ PUT images → R2 (presigned)                         │
   │                                                          │ POST /api/renders/callback (HMAC-signed, idempotent)│
   │                                                          └────────────────────────────────────────────────────┘
   │                                    callback: success → capture credits, status 'done'; failure → release hold
```

**Queue / dispatch options:**

| Option | Status | Fit |
|---|---|---|
| Modal `spawn()` + call ID (worker retries configured in Modal) | GA | **MVP**: Modal *is* the queue; one fewer system [inference] |
| Vercel Queues | **Public beta** (since Feb 2026), billed per 4 KiB operation, retention ≤ 7 days, visibility timeout ≤ 60 min, 32 configured retries then forced backoff [primary, https://vercel.com/docs/queues/pricing] | Good later; beta status is a risk for a paid feature |
| Upstash QStash | GA | Simple HTTP push with retries + DLQ; good if you want provider-neutral dispatch |
| Inngest / Trigger.dev | GA | Durable multi-step workflows (render → gate → upscale → notify), concurrency limits, replays. Worth it at v2 when the pipeline has 3+ steps [estimate] |

**Credits (Postgres / Neon):** an append-only `credit_ledger` (grant, hold, capture, release, refund) with an
idempotency key per job; balance = sum. On request: insert `hold` in the same transaction as the job rows. On success
callback: `capture` (idempotent on job id). On terminal failure or a watchdog timeout (cron every few minutes: jobs
`running` longer than e.g. 10 min → failed): `release`. Partial packs: capture per delivered image. A user-facing
"report a bad render" → manual `refund` entry.

**Caching:** key every image by
`sha256(designRevisionHash, cameraPresetId + camera params, lightingPresetId, resolution, spp/quality,
pipelineVersion, blenderVersion, assetLibraryVersion)`. Omitting pipeline/asset versions means a material-library
upgrade silently serves stale renders. A cache hit returns instantly; decide whether a hit still costs a credit
(recommendation: re-downloading your own render is free; a hit on the *same* design by the same org is free).

**Storage:** Cloudflare R2 with an **EU jurisdiction bucket**: ~$0.015/GB-month, **zero egress**
[secondary, https://upstash.com/kb/cloudflare-r2-pricing-in-2026-storage-operations-and-real-monthly-bills; a
secondary report says R2 Standard storage rises 23 % from Jan 2027]. Vercel Blob bills storage, operations and
transfer (free tier 1 GB / 10 GB transfer) [primary, https://vercel.com/docs/vercel-blob/usage-and-pricing] —
fine at low volume, egress makes R2 cheaper for image-heavy use. Store a JPEG/AVIF delivery copy (~0.4–1 MB at
1080p) and optionally the PNG master; a 4-image pack ≈ 2–4 MB → storage cost negligible.

**Status updates:** polling every 2–3 s is simplest and fits Vercel functions; SSE is fine; WebSockets need a
third-party realtime service — not worth it for a 1–2 minute job.

**Data residency [estimate]:** design geometry is not personal data, but the job carries user/org IDs — keep them
out of the worker payload (send opaque job IDs and signed URLs only). If EU-only processing is a sales requirement,
pin the Modal region (+15–75 % cost) or use AWS eu-central-1.

---

## 7. Recommendations

### 7.1 MVP — cheapest that looks good

- **Engine:** Blender Cycles (pinned version, e.g. `bpy` 4.5 as in Modal's example) headless on **Modal L4**,
  scale-to-zero; 1920×1080, 128 spp, adaptive sampling, OIDN denoise on CUDA (OptiX if verified), AgX.
- **Scene:** existing deterministic builders → `GLTFExporter` `.glb` + manifest; stable material names mapped to a
  Blender material library built from vendor swatches + ambientCG normal/roughness; 2 vendored Poly Haven HDRIs.
- **Views:** 4 auto presets (hero corner, 2 elevations or island ¾, 1 close-up), **day** lighting only.
- **Infra:** Modal `spawn` (no extra queue), R2 EU, Postgres ledger with hold/capture/release, polling.
- **Cost [estimate]:** ≈ $0.013–0.03 GPU per Full-HD image (pack vs single; ×1.15–1.75 if EU-pinned); + overhead
  (cold starts, retries, failures, storage, ~+50 %) → **budget $0.03–0.05 per image**.
- **Turnaround [estimate]:** 30–90 s for the first image (cold), **~1–2.5 min for a 4-angle pack**.
- **Price:** **1 credit = 1 Full-HD image**. Sell in packs (e.g. 10 credits €7.90, 40 credits €24.90) — at
  €0.60–0.80/image the margin over $0.05 cost is > 90 %, and packs amortise per-transaction card fees (a fixed
  ~€0.25 per card payment would eat a single €1 sale) [estimate; check Stripe's current EU fees].
- **Effort [estimate]:** worker image + render script + material library + presets + ledger ≈ 2–3 weeks for one
  developer, most of it material/lighting tuning.

### 7.2 v2 — best quality

- Cycles on **L40S** (faster, similar cost/image), 256 spp, 1440p base; **4K** option.
- **Evening** preset with modelled fixtures/LED strips; close-ups with DOF; staged props.
- **Free in-browser preview** with three-gpu-pathtracer (after the three.js ≥ r187 / WebGPU upgrade) for angle
  selection and instant gratification; paid server render for the final.
- Optional **AI detail upscale** to 4K (precision mode, low creativity) **behind the colour/edge gate** with fallback
  to native 4K.
- Workflow engine (Inngest/Trigger.dev) for render → gate → upscale → notify; email/notification when done.
- **Cost [estimate]:** native 4K ≈ $0.06–0.10; with AI detail upscale ≈ $0.15–0.30. **Price 4K at 3–4 credits**
  (≈ €1.80–3.20 at €0.60–0.80/credit) → margin ≈ 85–97 %.
- **Turnaround:** 1–3 min per 4K image; pack of 4 in ~3–6 min on one L40S, or fan out one container per camera
  for ~1–2 min total at the same cost.

### 7.3 What not to do

- Don't sell AI-only renders as product images (Nano Banana-class editors change geometry — APS test).
- Don't port the builders to Blender Python — export glTF from the one source of truth.
- Don't run always-on GPU VMs early. Modal L4 all-in (≈ $1.06/h incl. CPU/RAM) vs AWS g6.xlarge on-demand in EU
  (≈ $1.01/h) means on-demand VMs never clearly win; only spot (~$0.36/h) or reserved pricing does, and only
  above roughly 35–50 % sustained utilisation [estimate].
- Don't rely on Vercel Queues (beta) for money-moving state; the Postgres ledger is the source of truth.

---

## 8. Benchmark recipe (turn the estimates into numbers, ~half a day)

1. Export 3 representative designs (small L, large U + island, galley) to `.glb` from the app.
2. Cycles: on a Modal L4 and an L40S function, run
   `blender -b --factory-startup --python render.py -- design.glb 1920 1080 128` with
   `--cycles-print-stats`; record import time, render time per camera, peak VRAM. Repeat at 256 spp and 3840×2160.
3. Record cold-start time (first call after scale-to-zero) separately from warm calls.
4. Browser: load the same scene with `WebGPUPathTracer`, `maxSamples = 128`, read
   `(await pathTracer.getSampleCountsAsync()).samplesPerSecond` and time-to-`complete` on a desktop dGPU, an Apple
   M-series laptop, and a recent iPhone.
5. AI: send one base image + depth + canny to `fal-ai/flux-control-lora-depth/image-to-image` at strengths 0.25 /
   0.4 / 0.6; measure ΔE per material region against the base.
6. Compute $/image = seconds × (GPU + CPU + memory rate) × region multiplier; set credit price at ≥ 10× cost.

---

## 9. Sources

- three-gpu-pathtracer repo, releases, API, denoise example — https://github.com/gkjohnson/three-gpu-pathtracer ,
  https://github.com/gkjohnson/three-gpu-pathtracer/releases ,
  https://raw.githubusercontent.com/gkjohnson/three-gpu-pathtracer/main/src/webgpu/API.md ,
  https://raw.githubusercontent.com/gkjohnson/three-gpu-pathtracer/main/example/denoise.js
- npm registry: https://registry.npmjs.org/three-gpu-pathtracer/latest , https://registry.npmjs.org/oidn-webgpu
- OIDN weights (Apache-2.0): https://github.com/RenderKit/oidn-weights
- WebGPU browser support: https://web.dev/blog/webgpu-supported-major-browsers
- Headless Chrome with GPUs: https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/server-side-headless-linux-chrome-with-gpus.md ,
  https://developer.chrome.com/blog/supercharge-web-ai-testing
- three.js WebGPURenderer manual: https://threejs.org/manual/en/webgpurenderer
- Rayzee: https://cdn.jsdelivr.net/npm/rayzee@7.15.0/README.md
- Blender GPU rendering manual: https://docs.blender.org/manual/en/5.0/render/cycles/gpu_rendering.html
- Blender glTF add-on manual: https://docs.blender.org/manual/en/latest/addons/import_export/scene_gltf2.html
- Blender headless background issue: https://projects.blender.org/blender/blender/issues/77339
- Blender licence: https://www.blender.org/about/license/
- Oracle A10 Blender timings: https://blogs.oracle.com/cloud-infrastructure/post/graphics-rendering-nvidia-a10-gpu-oci
- RTX 4090/5090 Blender Open Data: https://irendering.net/rtx-4090-render-benchmark-2026-blender-v-ray-redshift-octane-results/
- Modal pricing: https://modal.com/pricing ; Modal Blender example: https://modal.com/docs/examples/blender_video
- RunPod serverless pricing: https://docs.runpod.io/serverless/pricing
- Replicate pricing: https://replicate.com/pricing (via https://toolradar.com/tools/replicate/pricing)
- AWS g6.xlarge eu-central-1: https://www.doit.com/compute/spot/eu-central-1/g6.xlarge
- vast.ai 4090: https://computeprices.com/providers/vast/gpus/rtx4090
- LuxCoreRender 2.10: https://www.cgchannel.com/2025/05/luxcorerender-2-10-and-blendluxcore-2-10-have-been-released/
- Verge3D licensing: https://www.soft8soft.com/licensing/
- Chaos V-Ray App SDK home design: https://www.chaos.com/vray/application-sdk/home-design
- Threekit photoreal 2D: https://www.threekit.com/solutions/photorealistic-2d ; Roomle: https://www.roomle.com/en/rubens/level-3
- Plum Living configurator: https://discourse.threejs.org/t/how-was-plum-living-s-configurator-built-photorealism-performance/81080
- fal FLUX depth: https://fal.ai/models/fal-ai/flux-pro/v1/depth/llms.txt ,
  https://fal.ai/models/fal-ai/flux-control-lora-depth/image-to-image ; fal pricing: https://fal.ai/pricing ;
  FLUX.2 pro edit: https://fal.ai/models/fal-ai/flux-2-pro/edit/llms.txt
- Magnific API pricing: https://docs.magnific.com/api-reference/image-upscaler-creative/image-upscaler
- Autodesk APS ControlNet test: https://aps.autodesk.com/blog/do-you-still-need-controlnet-testing-next-gen-models-viewer-scenes
- BFL AI rendering: https://bfl.ai/use-cases/ai-rendering
- Poly Haven licence: https://polyhaven.com/license ; ambientCG licence: https://docs.ambientcg.com/license/
- Vercel Queues pricing/limits: https://vercel.com/docs/queues/pricing ; public beta: https://vercel.com/changelog/vercel-queues-now-in-public-beta
- Vercel Blob pricing: https://vercel.com/docs/vercel-blob/usage-and-pricing
- R2 pricing: https://upstash.com/kb/cloudflare-r2-pricing-in-2026-storage-operations-and-real-monthly-bills ,
  https://developers.cloudflare.com/r2/pricing/
- Trigger.dev: https://trigger.dev/pricing , https://trigger.dev/docs/runs/max-duration
