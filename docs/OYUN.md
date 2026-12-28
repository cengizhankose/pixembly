# Pixembly: Oyun Tasarımı

English: [GAME.md](GAME.md)

## Tek cümle

Sanayi Devrimi'nde fabrika kuruyorsun. Hammaddeyi makinelerden geçirip sonsuz yeni ürün icat
ediyor, ilk üreten sen olursan patentini alıyor, rakip sanayicileri geçip 1851 Büyük Sergisi'ni
kazanıyorsun.

## Oyun akışı

1. **Açılış.** Robot kol logoyu piksel piksel monte eder. Continue / New Factory / Visit / Settings.
2. **İlk 5 dakika.** Telgraflar oynatarak öğretir: ocak koy, konveyör sürükle, fırına bağla, depoya ver.
   İlk Iron Ingot → icat bildirimi → ilk patent.
3. **Büyüme.** Charter'lar (aşağıda) yeni bina açar. Pazar aynı ürüne doyar, fiyat düşer; bu yüzden
   sürekli yeni icat gerekir.
4. **Yarış.** Üç rakip görünür biçimde icat geliştirir (gazetede yüzde olarak). Önce sen patentlersen
   telif alırsın. Önce onlar alırsa satışından pay öder ya da lisans satın alırsın.
5. **Final.** Exhibition Hall kurulur, 5 farklı patentli icat sergilenir, jüri puanı rakiplerle
   karşılaştırılır. Kazanırsan kapanış ekranı ve istatistikler; kaybedersen daha iyi eserle tekrar.
6. **Endless.** Aynı fabrikayla sınırsız devam.

Hedef süre: ilk bitiriş 60-90 dakika. Hız 1x / 2x / 4x ve duraklatma var.

## Charter'lar

| # | Ad | Şart | Açılan |
|---|---|---|---|
| 1 | Open for Business | 10 Iron Ingot teslim | Press, Lathe |
| 2 | The Toolmaker | 10 Iron Plate, 10 Iron Rod, 1 patent | Splitter, Loom |
| 3 | Cottage Industry | 10 Cloth, 10 Plank, 3 patent | Assembler, Tunnel |
| 4 | The Works | 8 Gearbox, 8 Crate, 6 patent | Sorter, Vat, Express Belt |
| 5 | Age of Steam | 3 Steam Engine, 10 patent | Steam Drive |
| 6 | Dark Satanic Mills | 3 Power Loom, 15 patent | Rail Depot |
| 7 | The Iron Road | 3 Locomotive, 20 patent | Exhibition Hall |
| 8 | The Great Exhibition | Sergide 5 farklı kendi patentin, rakiplerden yüksek puan | Kapanış, Endless |

Teslim = Depot'ya giren ürün. Sayaç yalnızca o charter aktifken işler.

## Kurallar

- **Zaman:** 20 tick/sn. Simülasyon tamamen deterministik: aynı tohum ve aynı komutlar aynı sonucu verir.
- **Harita:** 256×256. 8 hammadde: iron ore, copper ore, coal, stone, log, cotton, sand, clay.
  Başlangıç çevresinde her birinden bir yatak garantili.
- **Makine:** Furnace, Press, Lathe, Loom tek girdi; Assembler ve Vat iki girdi. Anlamsız işlem
  "Scrap" verir (değeri düşük, patentlenemez), böylece deneme cezasız ama ödülsüz kalır.
- **Değer:** Girdilerden türetilir, elle fiyat yazılmaz. Üretim süresi tier ile artar.
- **Pazar:** Her satış o ürünün talebini düşürür, talep zamanla toparlanır. Aynı aile (şekil + malzeme)
  talebi kısmen paylaşır. Depo ürünleri otomatik satar; ürün bazında "Keep" açılabilir.
- **Patent:** Ücretli. Kendi patentin +%50 satış ve rakiplerden telif. Rakip patenti: satışın %30'u ona
  gider, lisans alınca biter. Scrap ve hammadde patentlenemez.
- **Sözleşmeler:** Aynı anda 3 müşteri teklifi. Bildiğin üründen N adet, pazarın üstünde ödeme.
- **Steam Drive:** Kömür, kok veya odun kömürü yakar, 3 kare yarıçapındaki makineleri 2 kat hızlandırır.
- **Kaybetme yok.** Para biterse yıkım tam iade verir; fabrika hiçbir zaman kilitlenmez.
- **Kayıt:** 10 saniyede bir ve her icatta otomatik. Dışa / içe aktarılabilir.

## Çevrimiçi (isteğe bağlı)

Sunucu kapalıyken oyunun tamamı oynanır. Sunucu varsa: dünyada ilk patent kaydı, fabrika ziyareti,
lisans / ürün / makine pazarı.
