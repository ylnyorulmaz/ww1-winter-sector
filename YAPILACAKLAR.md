# Yapılacaklar: mangalar ve asker ruh hali

Bu dosya nerede kaldığımızı gösterir. Her madde bitince yanına **DONE** yazılır ve aynı anda commit atılır.
İş yarıda kalırsa: DONE yazmayan ilk maddeden devam edilir. Branch her committe oynanabilir durumdadır.

Branch: `feat/mangalar` · Oyun tek dosya: `index.html`

## Adım 1: Mangalar ve ruh hali (şimdi)

| # | İş | Durum |
|---|---|---|
| 1 | **Üç manga:** 30 asker onar kişilik üç mangaya ayrılır. Birinin başında çavuş, ikisinin başında onbaşı var. Başlarının üstünde manga numarası görünür. | ✅ **DONE** |
| 2 | **Manga seçme:** askere tıklayınca bütün mangası seçilir. `1` `2` `3` mangalar, `4` tank, `5` hepsi. Altta her manganın kartı: komutanı, kaç kişi kaldığı, morali, ne yaptığı. | ✅ **DONE** |
| 3 | **Yürü:** emir mangaya verilir. Mangalar yan yana gider, askerler vardıkları yerde siperi kendi bulur. Panikten çıkan asker mangasının peşinden koşar. | ✅ **DONE** |
| 4 | **Siper al (`C`):** herkes en yakın sipere girer, siper bulamayan yere yatar ve oradan ateş eder. | ✅ **DONE** |
| 5 | **Geri çekil (`R`):** manga kendi siperine koşar, orada toparlanır. Korkanlar da bu emri dinler. | ✅ **DONE** |
| 6 | **Komutan vurulursa:** manga sarsılır, emirleri geç uygular. `P` ile yerine birini seçersin, seçmezsen bir süre sonra en kıdemli asker komutayı alır. | ✅ **DONE** |
| 7 | **Telefon:** dokun = seç ya da yürü, parmakla kaydır = harita, iki parmak = yakınlaştır ve döndür, askere basılı tut = kartı. Küçük ekrana sığan düğmeler. | ✅ **DONE** |
| 8 | **Asker kartı, kimlik:** adı soyadı, rütbesi, birliği ve mangası, yaşı, nereli olduğu, sivildeki işi, en yakın arkadaşı. | ✅ **DONE** |
| 9 | **Asker kartı, ruh hali:** başına gerçekten ne geldiyse o. Örnek: cenge hazır, kana susamış, arkadaşının öcünü istiyor, korkmuş, "kaybediyoruz" diyor, acemi ve eli ayağı titriyor. Kendi ağzından bir cümle ve nedeni yazar. | ✅ **DONE** |
| 10 | **Ruh hali savaşa yansır:** öç isteyen ve kana susayan daha zor korkar ama geri çekilmeye ayak sürür. | ✅ **DONE** |
| 11 | **Denge:** savaşlar otomatik oynatılıp ölçülür. Önceki ölçüm: yalnız taarruz tuşu %47, bombayla oynayan %93 kazanıyor, 30 askerin 18'i gidiyor. | ✅ **DONE** |
| 12 | **Son kontrol ve main'e alma:** bilgisayar ve telefon boyutunda deneme, sonra merge. | ✅ **DONE** |

## Sonraki adımlar (şimdi yapılmıyor)

- **Adım 2, hazırlık ve karşı taarruz:** ikmal puanıyla siper, kum torbası, makineli yeri kur, "Savaşa başla" de. Çiftliği alınca Almanlar karşı taarruza geçer, mevziyi çevirip tutarsın.
- **Adım 3, yaralılar ve sefer:** vurulanların çoğu yaralanır, arkadaşı sürükleyip getirir. Sağ kalanlar sonraki savaşa geçer, sefer beş savaş sürer.
- **Adım 4, sahra topu ve topçu desteği:** puanla çağrılır.

## Notlar

- Ortadaki 2. manganın çavuşu, 1. ve 3. manganın onbaşısı var. `P` artık serbest terfi değil, komutansız kalan mangaya komutan seçme tuşu.
- Komutan seçilmezse 15 saniye sonra en kıdemli asker kendiliğinden alır. Geriye yalnız çömez kaldıysa kimse almaz, sen seçmelisin.
- Tek asker seçmek kalktı: askere tıklamak mangasını seçer.
- Ruh hali zarla belirlenmez, kartta nedeni de yazar. Arkadaşı ölen kıdemli genelde öç ister, çömez genelde yıkılır.
- Başta üç komutan olması hücumu çok güçlendirdi. Dengelemek için bizim tüfeğin isabeti %34'ten %32'ye indi, Almanlarınki %60'tan %66'ya çıktı, rütbenin verdiği ek can azaldı.

### Denge ölçümü (bilgisayarın kendi kendine oynadığı savaşlar)

| Oynayış | Önce kazanma | Şimdi kazanma | Şimdi ortalama kayıp |
|---|---|---|---|
| Yalnız taarruz tuşu | %45 (40 savaş) | %53 (60 savaş) | 27 / 30 |
| Taarruz, arada bomba | %98 (40 savaş) | %90 (20 savaş) | 19 / 30 |
| Mangaları ayrı yürüt, siper aldır, bomba at | yoktu | %98 (40 savaş) | 12 / 30 |

### Denenmeyenler

- Gerçek telefon ve gerçek ekran kartı. Telefon boyutu ve parmak hareketleri taklit edilerek denendi.
