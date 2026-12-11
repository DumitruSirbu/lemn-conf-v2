# Domain name research: 3D furniture configurator (consumer + white-label B2B)

Date: 2026-12-11. All availability checks ran from this machine on this date. The raw responses are in the appendix.

**Caveats. Read these first.**
- A registry 404 (RDAP) or `DOMAIN NOT FOUND` (WHOIS) means the name is **not registered at the registry right now**. It does not mean you can buy it at standard price. Registries can hold a name as **premium or reserved**, and a registrar can still sell it at a high price or refuse it. **Confirm the price at a registrar (Cloudflare, Porkbun, Namecheap) before relying on any of these.**
- **Trademark checks were web searches only.** USPTO (`tmsearch.uspto.gov/api-v1-0-0/tmsearch`) returned HTTP 404. EUIPO/TMview (`tmdn.org/tmview/api/...`) returned an HTML "Request Rejected" page. Neither register could be queried, so these notes are **not clearance**. They only show that nothing obvious turned up. Before committing, search the finalists by hand at USPTO, EUIPO/TMview, OSIM (Romania) and Rospatent/FIPS (Russia) in Nice classes 9, 42 and 20.
- **.home does not exist.** It is absent from the IANA RDAP bootstrap and from the IANA root zone database (`iana.org/domains/root/db/home.html` returned 404). ICANN never delegated it, so it cannot be registered.
- **.design checks are partial.** `rdap.nic.design` started returning HTTP 403 (blocking or rate-limiting this client) about 100 names into the scan, and still returned 403 on a retry with 2-second spacing. .design status is known only for names checked before the block.
- **The Google .app registry returned 429 (rate limit)** on part of the batch 3–4 .app scan. Every top-15 name was then re-checked one at a time with 1-second spacing; see `fin.txt`.

## Method

- **Candidates.** 249 brainstormed across these styles: invented words, compounds, words from Romanian, Russian, Italian and Latin (lemn = wood, dulap = cupboard or wardrobe, korpus/corp = cabinet carcass, mebel/mobilă = furniture, spazio/stanza = space/room, ebano = ebony), and "-ly" forms. The four batch files are `names.txt`, `names2.txt`, `names3.txt` and `names4.txt`.
- **.com.** All 249 were checked against Verisign RDAP.
- **.app / .io / .design.** Checked for batches 1–2 (173 names). Batches 3–4 got .app and .io.
- **.co.** No RDAP service exists, so `whois.registry.co` was used.
- **Finalists.** 34 names were re-checked on .com, .app, .io, .studio and .ai.
- **Endpoint calibration.** Each endpoint was tested with a known-registered and a random name. Google RDAP (.app), Identity Digital RDAP (.io/.ai/.studio) and nic.design all answered 200 for google.* and 404 for a random string. **`rdap.org` returned 404 for google.io and google.co, so its 404s are unreliable for those ccTLDs and it was not used.** `rdap.nic.co` timed out.
- **.com scarcity.** Of 249 names, only 25 were free on .com. Every real word, and almost every two-syllable coinage (kivo, mobyx, furnio, roomly, nooka, plano, modulo and others), is taken. That is why the .com-free survivors are mostly three-syllable coinages.

## Top 15 available

**Legend.** ✅ = registry 404 or WHOIS not-found on the date above. ❌ = registered. n/c = not checked (blocked).

| # | Name | .com | .app | .io | .co | .studio | .ai | .design | Meaning / why | Pronunciation (EN / RO / RU) | Trademark / conflict notes (web search only) |
|---|------|------|------|-----|-----|---------|-----|---------|---------------|------------------------------|-----------------------------|
| 1 | **spaziro** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | From Italian *spazio*, "space/room". About space, not kitchens, so it covers wardrobes and bathrooms. | Low risk. EN readers say "spa-ZEE-ro"; IT/RU readers say "spa-TSEE-ro" (Спациро). Both work; pick one for marketing. | No hits for the exact string. Nearest are generic "Spazio …" names. |
| 2 | **korpika** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | *korpus* / RO *corp* is the cabinet carcass, the product's basic unit. Readable in RO and RU (Корпика); friendly "-ika" ending. | Easy in all three. C/K dictation risk: also register **corpika.com**, which is free. | No hits. Nearest is Corpiva (WordPress theme): low risk. |
| 3 | **dulapo** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (early scan) | RO *dulap* = cupboard/wardrobe; Turkish *dolap*. A piece of furniture, not a room. 6 letters. | Easy: "doo-LAH-po" / Дулапо. | No hits. Meaning lands only for RO/MD/TR speakers; neutral elsewhere. |
| 4 | **mobvara** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | *mob-* (mobilă, mobilier, Möbel) + *-vara*. RU *варить* ("to cook") gives a light kitchen echo. | Easy: "mob-VAH-ra" / Мобвара. | No hits. Nearest is the "mobrava" Android developer: low risk. |
| 5 | **lemnika** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | RO *lemn* = wood. Echoes the current project name, Lemnaria: a plus if the parent brand stays, a minus if the product needs a separate identity. | "LEM-nee-ka" / Лемника; "mn" cluster is mild in EN. | **Medium risk in RO:** "Lemnia Furniture" (Cluj) is a solid-wood furniture maker. |
| 6 | **mebliva** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | *mebel* (RU/UA, furniture) + *-iva*. Instantly reads as "furniture" to RU/UA speakers. | Easy in RU/RO; EN "meb-LEE-va" fine. | **Medium risk in RU:** "MebelVia", a Russian furniture retailer. |
| 7 | **nookamo** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | *nook* (cosy corner) + *amo* ("I love"). Warm, consumer-friendly. | EN fine. RO/RU say "noo-KAH-mo" (Нукамо); the "nook" pun lands only in EN. | No hits. |
| 8 | **roomamo** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | *room* + *amo*, "I love (my) room". | EN fine. RO/RU say "ROOM" as "rum" (Румамо), a slight "rum" association. | No exact hits. The Room- prefix is crowded in this exact market: **Roomle** (3D furniture configurator) and **Roomvo** (room visualizer). Expect weaker distinctiveness. |
| 9 | **korpiva** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | Same root as Korpika, softer ending. | Easy / Корпива. | Similar to Corpiva (WordPress theme): low risk. |
| 10 | **spazika** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | *spazio* + *-ika*. Spaziro's sibling, playful. | Same z/ts split as Spaziro. | No hits. |
| 11 | **mebliro** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | *mebel* + *-iro*. | Easy / Меблиро. | No hits. Weaker than Mebliva but further from MebelVia. |
| 12 | **dulapia** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/c | *dulap* + *-ia*, "land of cupboards". | Easy. | No hits. |
| 13 | **ebeno** | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (early scan) | IT *ebano* / Latin *ebenus* = ebony, a cabinet-making wood. 5 letters. | Very easy: "EH-beh-no" / Эбено. | No exact hits. Nearest is EBOliving (Italian furnishings): low to medium risk. .com taken. |
| 14 | **stanzio** | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (early scan) | IT *stanza* = room. | EN "STAN-zee-o"; RU/IT "-tsio". | No hits. .com taken. |
| 15 | **cabivo** | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (early scan) | *cab(inet)* + *-ivo*. | Easy: "ka-BEE-vo" / Кабиво. | No hits. Nearest is Ca'BerBen (wine): no conflict. .com taken. |

## Top 3 recommendation

1. **spaziro.com.** It names *space* rather than *kitchen*, so it stretches to wardrobes and bathrooms without a rebrand. It is free on every TLD checked. It works as a white-label host (`acme.spaziro.com`) and app host (`design.spaziro.com`). No conflicting brand turned up.
2. **korpika.com.** The name means "carcass" to the trade audience (manufacturers) in RO and RU, the B2B side. It still sounds friendly to consumers. Register **corpika.com** as well (also free) to absorb the C/K spelling.
3. **dulapo.com.** It is the shortest .com-free option (6 letters) and a concrete furniture word. Its weakness is that the meaning is opaque outside RO/MD/TR. It stays clean on .app, .io, .co and .design.

**Runner-up if the Lemnaria name should carry over: lemnika.com.** Check "Lemnia" in OSIM/EUIPO first.

**Before buying:**
- (a) Check registrar pricing for premium flags.
- (b) Search USPTO and EUIPO by hand in classes 9, 42 and 20.
- (c) Register the .com plus the .app (HSTS-preloaded, good for the configurator subdomain story) defensively.

## Excluded, despite available domains

| Name | Why excluded |
|------|--------------|
| roomuvo (.com free) | One letter from **Roomvo**, a room-visualization platform in the same market. High confusion risk. |
| kitchdraw (.com free) | Near-identical to **KitchenDraw** (Transtechnology SAS, kitchen/bath/wardrobe design software). Also tied to "kitchen" and 9 letters long. |
| furnova (.app/.io free) | **Furnova** is an existing furniture brand/webshop; **Furninova** is a furniture maker. |
| mobelo (.app/.io free) | Close to **Mobello**, a furniture maker exhibiting at the Kortrijk design fair. |
| casavo (.app/.io free) | **Casavo** is an established Italian proptech company (home buying/selling). |
| lemnava / lemnavo / lemnely (.com free) | Weaker siblings of Lemnika with the same Lemnia proximity. |
| korpuso / korpusly (.com free) | Clunky; "korpus" also means "text corpus" (Korp corpus tools). |
| cupbora / cupboro (.com free) | Meaning lands only in English; "cup" reads oddly in RO/RU. cupbora.app is taken. |
| nookazo / roomazo (.com free) | Fine, but the "-azo" ending sounds harsher than "-amo". Kept as backups. |

## Notable names I liked that are taken (.com)

- **Most short names are gone.** The following are all registered on .com: kivo, mobyx, mobiro, furnio, casaro, kabino, vesto, plano, planora, formio, modura, mobilio, roomio, nooka, roomkit, roomforge, casecraft, fitcraft, roomfit, homeforge, nookly, fitly, planly, shelfly, roomly, korpus, modulor, spazio, stanzio, mobix, ebeno, lignova, casevo, casify, cabivo, interio, roomcraft, woodly and others. See the appendix files `com.txt` through `com4.txt`.
- **Taken on .com but free on .app, .io and .design:** casevo, lignova, lignix, cabivo, ebeno, stanzio, mobri, mobexo, casavo, mobeo. casevo, lignova, casavo and mobeo are also taken on .co (see `co_raw.txt`).

## Sources for trademark/conflict notes

- [Roomvo (get.roomvo.com)](https://get.roomvo.com/)
- [KitchenDraw on SourceForge](https://sourceforge.net/app/kitchendraw/)
- [KitchenDraw on European Purpose](https://europeanpurpose.com/tool/kitchen-draw)
- [Lemnia Furniture, Revista Din Lemn](https://revistadinlemn.ro/en/2025/03/29/lemnia-furniture-from-logs-to-premium-pieces-of-furniture-an-authentic-story-from-transylvania)
- [MebelVia on ok.ru](https://ok.ru/mebelviaru)
- [Mobello exhibitor listing](https://kortrijk.design-nation.eu/en/visit/exhibitor-list/exhibitor/?id=120030)
- [Furnova webshop brand page](https://pagebuilder.webshopworks.com/4_furnova)
- [Furninova on moebel.de](https://www.moebel.de/marken/furninova)
- [Corpiva WordPress theme](https://tl.wordpress.org/themes/corpiva/)
- [EBOliving on Wescover](https://www.wescover.com/creator/eboliving)
- [mobrava on AppBrain](https://www.appbrain.com/dev/mobrava/)
- Roomle is cited from background knowledge, not from a search run this session. Verify it before relying on it.

## Appendix A: exact commands

Working directory: `/private/tmp/claude-501/s/867538150314/scratchpad`. The raw files are kept there.

```bash
# RDAP bootstrap
curl -s https://data.iana.org/rdap/dns.json -o dns.json
#  -> app: https://pubapi.registry.google/rdap/   ai, studio: https://rdap.identitydigital.services/rdap/
#     design: https://rdap.nic.design/            com: https://rdap.verisign.com/com/v1/
#     io / co / home: not in bootstrap

# Calibration (raw codes)
# identitydigital google.io 200 | zzqxkvq.io 404 | rdap.org google.io 404 (!) | rdap.nic.co 000 (timeout)
# rdap.org google.co 404 (!) | nic.design zzqxkvq 404 / google 200 | google-rdap zzqxkvq.app 404 / google.app 200
# identitydigital google.ai 200 / zzqxkvq.ai 404 / zzqxkvq.studio 404
whois -h whois.registry.co google.co   # -> "Domain Name: GOOGLE.CO"
whois -h whois.registry.co zzqxkvq.co  # -> "The queried object does not exist: DOMAIN NOT FOUND"

# .com (each batch)
while read n; do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 \
  https://rdap.verisign.com/com/v1/domain/$n.com); echo "$n.com $c" >> com.txt; sleep 0.5; done < names.txt

# .app/.io/.design for batches 1-2
while read n; do
 a=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://pubapi.registry.google/rdap/domain/$n.app); sleep 0.4
 i=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://rdap.identitydigital.services/rdap/domain/$n.io); sleep 0.4
 d=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://rdap.nic.design/domain/$n.design); sleep 0.4
 echo "$n app=$a io=$i design=$d" >> alt.txt; done < all.txt

# .app/.io for batches 3-4 (scan.sh: same curl, sleep 0.5, one stream per registry)
./scan.sh names34.txt app https://pubapi.registry.google/rdap app34.txt &
./scan.sh names34.txt io  https://rdap.identitydigital.services/rdap io34.txt & wait

# .co (raw first matching line)
whois -h whois.registry.co $n.co | grep -m1 -E 'Domain Name:|DOMAIN NOT FOUND'

# Finalists: com/app/io/studio/ai, 1 s spacing on .app
#   (same curl -w '%{http_code}' against each RDAP base) -> fin.txt
# .design retry for top 15, 2 s spacing -> design_fin.txt (all 403 = blocked)

# .home
curl -s -o /dev/null -w '%{http_code}' https://www.iana.org/domains/root/db/home.html   # 404 (not delegated)
# Trademark DB probes
curl -s -o /dev/null -w '%{http_code}' "https://tmsearch.uspto.gov/api-v1-0-0/tmsearch?query=mebliva"      # 404
curl -s "https://www.tmdn.org/tmview/api/search/results?basicSearch=mebliva"   # 200 but HTML "Request Rejected"
```

## Appendix B: raw HTTP codes

### com.txt
```
kivo.com 200
mobyx.com 200
mobiro.com 200
furnio.com 200
casaro.com 200
domira.com 200
mobexa.com 200
kabino.com 200
vesto.com 200
plano.com 200
planora.com 200
formio.com 200
modura.com 200
mobilio.com 200
casevo.com 200
roomio.com 200
nooka.com 200
mobelo.com 200
mobiva.com 200
lignora.com 200
lignova.com 200
lignix.com 200
lemnix.com 200
domika.com 200
casify.com 200
fitto.com 200
cabino.com 200
cabivo.com 200
nichio.com 200
modulio.com 200
interio.com 200
roomkit.com 200
roomforge.com 200
casecraft.com 200
fitcraft.com 200
formcraft.com 200
planfit.com 200
roomfit.com 200
homeforge.com 200
nookly.com 200
fitly.com 200
planly.com 200
shelfly.com 200
boxly.com 200
cably.com 200
carcaso.com 200
lemnio.com 200
arbora.com 200
ebeno.com 200
casamo.com 200
casaly.com 200
domly.com 200
domio.com 200
homora.com 200
roomora.com 200
spatio.com 200
spazio.com 200
stanzio.com 200
mobix.com 200
mobri.com 200
furnly.com 200
furnix.com 200
furnova.com 200
joinly.com 200
korpus.com 200
korpo.com 200
modulor.com 200
modalo.com 200
cubico.com 200
boxora.com 200
layora.com 200
plania.com 200
planeo.com 200
roomeo.com 200
nicha.com 200
nicho.com 200
alcova.com 200
vitrina.com 200
mobexo.com 200
dulapo.com 404
casavo.com 200
mobira.com 200
kitbox.com 200
roomcraft.com 200
fitkit.com 200
casebox.com 200
domusa.com 200
mobila.com 200
fabrio.com 200
woodly.com 200
modly.com 200
roomly.com 200
formly.com 200
plankit.com 200
bildo.com 200
konfi.com 200
casetta.com 200
mobeo.com 200
```

### com2.txt
```
mobaro.com 200
kasivo.com 200
roomvia.com 200
furnivo.com 200
modevo.com 200
casoria.com 200
lemnara.com 200
domelo.com 200
mobvio.com 200
nookivo.com 200
plantivo.com 200
roomzy.com 200
cabzo.com 200
mobzy.com 200
korpuso.com 404
cubivo.com 200
fitora.com 200
fitlio.com 200
casorio.com 200
domivo.com 200
modevia.com 200
roomaro.com 200
roomivo.com 200
plavio.com 200
plavora.com 200
furnara.com 200
formaro.com 200
mobloo.com 200
casivo.com 200
domora.com 200
kabivo.com 200
dulapio.com 404
lemnivo.com 200
mobexi.com 200
nicheo.com 200
nichora.com 200
spaziro.com 404
camerio.com 200
roomsmith.com 200
casepad.com 200
roomdraft.com 200
fitdraft.com 200
planroom.com 200
draftroom.com 200
roomsketch.com 200
kitchdraw.com 404
roomdraw.com 200
moblo.com 200
mobaria.com 200
kivora.com 200
kivano.com 200
korvio.com 200
modzy.com 200
casezy.com 200
fitzo.com 200
roomazo.com 404
mebelio.com 200
mebelo.com 200
mebla.com 200
meblio.com 200
mebloo.com 200
mobilo.com 200
domuvo.com 200
habitro.com 200
habiro.com 200
abitavo.com 200
casalo.com 200
lignavo.com 200
lemnaro.com 200
woodivo.com 200
wooduo.com 200
buildivo.com 200
cupbora.com 404
cupboro.com 404
```

### com3.txt
```
mobzilo.com 200
kasolo.com 200
fitvara.com 200
domvara.com 200
casvara.com 200
mobvara.com 404
roomvara.com 200
spaziva.com 200
lemnava.com 404
korpika.com 404
mebliva.com 404
mobliva.com 200
nookara.com 200
kitvara.com 200
roomuvo.com 404
dulapia.com 404
casavia.com 200
roomloom.com 200
mobicraft.com 200
korvana.com 200
spazola.com 200
spazino.com 200
domazo.com 200
casazo.com 200
mobazo.com 200
fitazo.com 200
planazo.com 200
formazo.com 200
nookazo.com 404
modazo.com 200
cabazo.com 200
roomzio.com 200
korpusly.com 404
mebelux.com 200
casaluma.com 200
lumacasa.com 200
roomera.com 200
roomelo.com 200
plazmo.com 200
mobyla.com 200
mobella.com 200
kasaba.com 200
cabella.com 200
nidomo.com 200
nidavo.com 200
nidora.com 200
```

### com4.txt
```
meblora.com 200
mebliro.com 404
mebliko.com 200
meblaro.com 200
lemnavo.com 404
lemnira.com 200
lemnora.com 200
lemnely.com 404
lemnika.com 404
spazira.com 200
spazivo.com 200
spazika.com 404
korpiva.com 404
corpika.com 404
roomiva.com 200
roomika.com 200
kasiva.com 200
kasika.com 200
domiva.com 200
nookiva.com 200
modika.com 200
planika.com 200
mobika.com 200
mobiluma.com 200
casaviva.com 200
fitamo.com 200
roomamo.com 404
nookamo.com 404
mebamo.com 200
spaziamo.com 200
cabika.com 200
```

### alt.txt
```
kivo app=200 io=200 design=200
mobyx app=200 io=200 design=404
mobiro app=200 io=404 design=404
furnio app=404 io=200 design=404
casaro app=200 io=200 design=404
domira app=200 io=200 design=200
mobexa app=404 io=200 design=404
kabino app=200 io=404 design=404
vesto app=200 io=200 design=404
plano app=200 io=200 design=200
planora app=200 io=200 design=200
formio app=200 io=200 design=404
modura app=200 io=200 design=404
mobilio app=200 io=200 design=404
casevo app=404 io=404 design=404
roomio app=200 io=200 design=200
nooka app=200 io=200 design=404
mobelo app=404 io=404 design=404
mobiva app=200 io=200 design=404
lignora app=404 io=200 design=404
lignova app=404 io=404 design=404
lignix app=404 io=404 design=404
lemnix app=200 io=404 design=404
domika app=200 io=200 design=404
casify app=200 io=200 design=404
fitto app=200 io=200 design=404
cabino app=200 io=404 design=404
cabivo app=404 io=404 design=404
nichio app=404 io=200 design=404
modulio app=200 io=200 design=404
interio app=200 io=200 design=200
roomkit app=200 io=200 design=404
roomforge app=200 io=200 design=404
casecraft app=200 io=200 design=404
fitcraft app=200 io=200 design=404
formcraft app=200 io=200 design=404
planfit app=200 io=200 design=404
roomfit app=200 io=404 design=404
homeforge app=200 io=200 design=200
nookly app=200 io=200 design=404
fitly app=200 io=200 design=404
planly app=200 io=200 design=404
shelfly app=200 io=200 design=404
boxly app=200 io=200 design=404
cably app=404 io=404 design=404
carcaso app=200 io=404 design=404
lemnio app=404 io=200 design=404
arbora app=200 io=200 design=404
ebeno app=404 io=404 design=404
casamo app=200 io=404 design=404
casaly app=200 io=404 design=404
domly app=200 io=200 design=404
domio app=200 io=200 design=404
homora app=200 io=200 design=200
roomora app=200 io=200 design=200
spatio app=200 io=200 design=200
spazio app=200 io=200 design=200
stanzio app=404 io=404 design=404
mobix app=200 io=200 design=404
mobri app=404 io=404 design=404
furnly app=200 io=404 design=404
furnix app=200 io=404 design=404
furnova app=404 io=404 design=404
joinly app=200 io=200 design=404
korpus app=200 io=200 design=404
korpo app=200 io=200 design=404
modulor app=200 io=200 design=200
modalo app=200 io=404 design=404
cubico app=404 io=200 design=404
boxora app=200 io=404 design=404
layora app=200 io=200 design=404
plania app=200 io=200 design=404
planeo app=200 io=200 design=404
roomeo app=200 io=200 design=404
nicha app=200 io=404 design=404
nicho app=200 io=200 design=404
alcova app=200 io=200 design=200
vitrina app=200 io=200 design=200
mobexo app=404 io=404 design=404
dulapo app=404 io=404 design=404
casavo app=404 io=404 design=404
mobira app=200 io=200 design=404
kitbox app=200 io=200 design=404
roomcraft app=200 io=404 design=404
fitkit app=200 io=200 design=404
casebox app=200 io=200 design=404
domusa app=404 io=404 design=404
mobila app=200 io=200 design=404
fabrio app=200 io=200 design=404
woodly app=200 io=200 design=404
modly app=200 io=200 design=200
roomly app=200 io=200 design=200
formly app=200 io=200 design=200
plankit app=200 io=200 design=200
bildo app=200 io=200 design=404
konfi app=200 io=200 design=404
casetta app=200 io=200 design=200
mobeo app=404 io=404 design=404
mobaro app=200 io=200 design=403
kasivo app=200 io=404 design=403
roomvia app=200 io=404 design=403
furnivo app=404 io=404 design=403
modevo app=200 io=404 design=403
casoria app=404 io=200 design=403
lemnara app=404 io=404 design=403
domelo app=404 io=404 design=403
mobvio app=404 io=404 design=403
nookivo app=404 io=404 design=403
plantivo app=200 io=404 design=403
roomzy app=404 io=200 design=403
cabzo app=200 io=404 design=403
mobzy app=404 io=404 design=403
korpuso app=404 io=404 design=403
cubivo app=404 io=404 design=403
fitora app=200 io=200 design=403
fitlio app=200 io=404 design=403
casorio app=200 io=404 design=403
domivo app=200 io=200 design=403
modevia app=404 io=404 design=403
roomaro app=404 io=404 design=403
roomivo app=404 io=404 design=403
plavio app=200 io=200 design=403
plavora app=200 io=404 design=403
furnara app=404 io=404 design=403
formaro app=404 io=404 design=403
mobloo app=404 io=404 design=403
casivo app=200 io=404 design=403
domora app=200 io=404 design=403
kabivo app=404 io=404 design=403
dulapio app=404 io=404 design=403
lemnivo app=404 io=404 design=403
mobexi app=404 io=404 design=403
nicheo app=404 io=404 design=403
nichora app=200 io=404 design=403
spaziro app=404 io=404 design=403
camerio app=404 io=404 design=403
roomsmith app=404 io=404 design=403
casepad app=200 io=200 design=403
roomdraft app=200 io=404 design=403
fitdraft app=404 io=404 design=403
planroom app=200 io=200 design=403
draftroom app=200 io=200 design=403
roomsketch app=200 io=404 design=403
kitchdraw app=404 io=404 design=403
roomdraw app=200 io=404 design=403
moblo app=200 io=404 design=403
mobaria app=404 io=404 design=403
kivora app=200 io=200 design=403
kivano app=200 io=200 design=403
korvio app=200 io=200 design=403
modzy app=404 io=404 design=403
casezy app=404 io=404 design=403
fitzo app=200 io=200 design=403
roomazo app=404 io=404 design=403
mebelio app=404 io=404 design=403
mebelo app=404 io=404 design=403
mebla app=404 io=404 design=403
meblio app=404 io=404 design=403
mebloo app=404 io=404 design=403
mobilo app=200 io=200 design=403
domuvo app=404 io=404 design=403
habitro app=404 io=404 design=403
habiro app=200 io=404 design=403
abitavo app=404 io=404 design=403
casalo app=200 io=404 design=403
lignavo app=404 io=404 design=403
lemnaro app=404 io=404 design=403
woodivo app=404 io=404 design=403
wooduo app=404 io=404 design=403
buildivo app=404 io=404 design=403
cupbora app=200 io=404 design=403
cupboro app=404 io=404 design=403
```

### app34.txt
```
mobzilo.app 404
kasolo.app 404
fitvara.app 404
domvara.app 404
casvara.app 404
mobvara.app 404
roomvara.app 404
spaziva.app 404
lemnava.app 404
korpika.app 404
mebliva.app 429
mobliva.app 404
nookara.app 404
kitvara.app 404
roomuvo.app 404
dulapia.app 404
casavia.app 200
roomloom.app 404
mobicraft.app 200
korvana.app 200
spazola.app 404
spazino.app 429
domazo.app 404
casazo.app 404
mobazo.app 404
fitazo.app 404
planazo.app 200
formazo.app 404
nookazo.app 404
modazo.app 404
cabazo.app 404
roomzio.app 404
korpusly.app 429
mebelux.app 429
casaluma.app 404
lumacasa.app 200
roomera.app 200
roomelo.app 404
plazmo.app 404
mobyla.app 200
mobella.app 200
kasaba.app 200
cabella.app 404
nidomo.app 404
nidavo.app 429
nidora.app 429
meblora.app 404
mebliro.app 404
mebliko.app 404
meblaro.app 404
lemnavo.app 404
lemnira.app 404
lemnora.app 404
lemnely.app 404
lemnika.app 404
spazira.app 404
spazivo.app 429
spazika.app 429
korpiva.app 404
corpika.app 404
roomiva.app 404
roomika.app 404
kasiva.app 404
kasika.app 200
domiva.app 200
nookiva.app 200
modika.app 404
planika.app 200
mobika.app 429
mobiluma.app 429
casaviva.app 200
fitamo.app 404
roomamo.app 404
nookamo.app 404
mebamo.app 404
spaziamo.app 404
cabika.app 404
```

### io34.txt
```
mobzilo.io 404
kasolo.io 200
fitvara.io 404
domvara.io 404
casvara.io 404
mobvara.io 404
roomvara.io 404
spaziva.io 404
lemnava.io 404
korpika.io 404
mebliva.io 404
mobliva.io 404
nookara.io 404
kitvara.io 404
roomuvo.io 404
dulapia.io 404
casavia.io 200
roomloom.io 404
mobicraft.io 200
korvana.io 200
spazola.io 404
spazino.io 404
domazo.io 404
casazo.io 404
mobazo.io 404
fitazo.io 404
planazo.io 200
formazo.io 404
nookazo.io 404
modazo.io 404
cabazo.io 404
roomzio.io 404
korpusly.io 404
mebelux.io 404
casaluma.io 404
lumacasa.io 404
roomera.io 200
roomelo.io 404
plazmo.io 404
mobyla.io 404
mobella.io 404
kasaba.io 404
cabella.io 404
nidomo.io 404
nidavo.io 404
nidora.io 200
meblora.io 404
mebliro.io 404
mebliko.io 404
meblaro.io 404
lemnavo.io 404
lemnira.io 404
lemnora.io 404
lemnely.io 404
lemnika.io 404
spazira.io 404
spazivo.io 404
spazika.io 404
korpiva.io 404
corpika.io 404
roomiva.io 404
roomika.io 404
kasiva.io 404
kasika.io 200
domiva.io 200
nookiva.io 404
modika.io 404
planika.io 404
mobika.io 404
mobiluma.io 404
casaviva.io 404
fitamo.io 404
roomamo.io 404
nookamo.io 404
mebamo.io 404
spaziamo.io 404
cabika.io 404
```

### co.txt
```
dulapo.co free
korpuso.co free
dulapio.co free
spaziro.co free
kitchdraw.co free
roomazo.co free
cupbora.co free
cupboro.co free
mobvara.co free
lemnava.co free
korpika.co free
mebliva.co free
roomuvo.co free
dulapia.co free
nookazo.co free
korpusly.co free
mebliro.co free
lemnavo.co free
lemnely.co free
lemnika.co free
spazika.co free
korpiva.co free
corpika.co free
roomamo.co free
nookamo.co free
```

### co_raw.txt
```
dulapo.co | The queried object does not exist: DOMAIN NOT FOUND
dulapio.co | The queried object does not exist: DOMAIN NOT FOUND
dulapia.co | The queried object does not exist: DOMAIN NOT FOUND
korpuso.co | The queried object does not exist: DOMAIN NOT FOUND
korpusly.co | The queried object does not exist: DOMAIN NOT FOUND
korpika.co | The queried object does not exist: DOMAIN NOT FOUND
corpika.co | The queried object does not exist: DOMAIN NOT FOUND
korpiva.co | The queried object does not exist: DOMAIN NOT FOUND
spaziro.co | The queried object does not exist: DOMAIN NOT FOUND
spazika.co | The queried object does not exist: DOMAIN NOT FOUND
mebliva.co | The queried object does not exist: DOMAIN NOT FOUND
mebliro.co | The queried object does not exist: DOMAIN NOT FOUND
mobvara.co | The queried object does not exist: DOMAIN NOT FOUND
lemnava.co | The queried object does not exist: DOMAIN NOT FOUND
lemnavo.co | The queried object does not exist: DOMAIN NOT FOUND
lemnika.co | The queried object does not exist: DOMAIN NOT FOUND
lemnely.co | The queried object does not exist: DOMAIN NOT FOUND
roomazo.co | The queried object does not exist: DOMAIN NOT FOUND
roomamo.co | The queried object does not exist: DOMAIN NOT FOUND
nookazo.co | The queried object does not exist: DOMAIN NOT FOUND
nookamo.co | The queried object does not exist: DOMAIN NOT FOUND
cupbora.co | The queried object does not exist: DOMAIN NOT FOUND
cupboro.co | The queried object does not exist: DOMAIN NOT FOUND
casevo.co | Domain Name: CASEVO.CO
lignova.co | Domain Name: LIGNOVA.CO
cabivo.co | The queried object does not exist: DOMAIN NOT FOUND
stanzio.co | The queried object does not exist: DOMAIN NOT FOUND
mobexo.co | The queried object does not exist: DOMAIN NOT FOUND
casavo.co | Domain Name: CASAVO.CO
mobeo.co | Domain Name: MOBEO.CO
mobri.co | The queried object does not exist: DOMAIN NOT FOUND
ebeno.co | The queried object does not exist: DOMAIN NOT FOUND
lignix.co | The queried object does not exist: DOMAIN NOT FOUND
casify.co | Domain Name: CASIFY.CO
```

### fin.txt
```
dulapo com=404 app=404 io=404 studio=404 ai=404
dulapio com=404 app=404 io=404 studio=404 ai=404
dulapia com=404 app=404 io=404 studio=404 ai=404
korpuso com=404 app=404 io=404 studio=404 ai=404
korpusly com=404 app=404 io=404 studio=404 ai=404
korpika com=404 app=404 io=404 studio=404 ai=404
corpika com=404 app=404 io=404 studio=404 ai=404
korpiva com=404 app=404 io=404 studio=404 ai=404
spaziro com=404 app=404 io=404 studio=404 ai=404
spazika com=404 app=404 io=404 studio=404 ai=404
mebliva com=404 app=404 io=404 studio=404 ai=404
mebliro com=404 app=404 io=404 studio=404 ai=404
mobvara com=404 app=404 io=404 studio=404 ai=404
lemnava com=404 app=404 io=404 studio=404 ai=404
lemnavo com=404 app=404 io=404 studio=404 ai=404
lemnika com=404 app=404 io=404 studio=404 ai=404
lemnely com=404 app=404 io=404 studio=404 ai=404
roomazo com=404 app=404 io=404 studio=404 ai=404
roomamo com=404 app=404 io=404 studio=404 ai=404
nookazo com=404 app=404 io=404 studio=404 ai=404
nookamo com=404 app=404 io=404 studio=404 ai=404
cupbora com=404 app=200 io=404 studio=404 ai=404
cupboro com=404 app=404 io=404 studio=404 ai=404
casevo com=200 app=404 io=404 studio=404 ai=404
lignova com=200 app=404 io=404 studio=404 ai=404
cabivo com=200 app=404 io=404 studio=404 ai=404
stanzio com=200 app=404 io=404 studio=404 ai=404
mobexo com=200 app=404 io=404 studio=404 ai=404
casavo com=200 app=404 io=404 studio=404 ai=200
mobeo com=200 app=404 io=404 studio=404 ai=404
mobri com=200 app=404 io=404 studio=404 ai=200
ebeno com=200 app=404 io=404 studio=404 ai=404
lignix com=200 app=404 io=404 studio=404 ai=404
casify com=200 app=200 io=200 studio=404 ai=200
```

### design_fin.txt
```
spaziro.design 403
korpika.design 403
dulapo.design 403
mobvara.design 403
lemnika.design 403
mebliva.design 403
nookamo.design 403
roomamo.design 403
korpiva.design 403
spazika.design 403
mebliro.design 403
dulapia.design 403
ebeno.design 403
stanzio.design 403
cabivo.design 403
```
