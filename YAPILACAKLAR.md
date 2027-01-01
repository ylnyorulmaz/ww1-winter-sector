# Yapılacaklar: WW1 Winter Sector

Bu dosya nerede kaldığımızı gösterir. Her madde bitince yanına **DONE** yazılır ve aynı anda commit atılır.
İş yarıda kalırsa: DONE yazmayan ilk maddeden devam edilir. Branch her committe oynanabilir durumdadır.

Oyun tek dosya: `index.html` · Adım 1 main'de · Adım 2, 3 ve 4 sormadan peş peşe yapılıyor, her biri kendi branch'inde ve kendi PR'ında.

## Adım 2: Hazırlık ve Alman karşı taarruzu ✅ bitti, main'de

Branch: `feat/karsi-taarruz`

Bir savaş şöyle akar: hazırlık (1 dakika) → hücum → mevziyi çevirme (1 dakika) → karşı taarruz. Toplam 5 ile 10 dakika.

| # | İş | Durum |
|---|---|---|
| 1 | **Savaşın aşamaları:** hazırlık, hücum, mevziyi çevirme, karşı taarruz. Üstte hangi aşamada olduğun ve varsa geri sayım yazar. Hazırlıkta kimse ateş etmez, `SAVAŞA BAŞLA` düğmesi hücumu açar. | ✅ **DONE** |
| 2 | **İnşa etme:** sınırlı ikmal puanıyla siper, kum torbası ve dikenli tel koyarsın. Fareyle tıkla, telefonda dokun. Geri alma ve hazır düzen düğmesi var. | ✅ **DONE** |
| 3 | **Bizim makineli yeri:** bir Vickers ve iki kişilik ekibi. En yakın mangadan iki asker başına geçer. | ✅ **DONE** |
| 4 | **Savaşırken kazma:** kalan puanla savaşın ortasında da kazılır. İki asker kürek sallar, yavaş ilerler, o sırada açıktadır ve ateş edemez. | ✅ **DONE** |
| 5 | **Mevziyi çevirme:** çiftlik alınınca savaş bitmez. Geriden takviye ve yeni ikmal gelir, Almanlar dönmeden mevziyi kuzeye çevirirsin. | ✅ **DONE** |
| 6 | **Alman karşı taarruzu:** kuzeyden dalga dalga gelirler, sıçraya sıçraya ilerler, el bombası atar, süngüyle girerler. Hepsini kırarsan kazanırsın, çiftliği kaptırırsan ya da birlik dağılırsa kaybedersin. | ✅ **DONE** |
| 7 | **Emirler yeni duruma uyar:** `SPACE` savunmaya geçirir, geri çekil ikinci hatta alır, eve girenler kuzey pencerelerine geçer. | ✅ **DONE** |
| 8 | **Ruh hali:** mektup yazan, son sigarasını içen, kazan, çiftliği aldığına inanamayan, karşı taarruzu gören asker. Kartında kendi cümlesi ve nedeni yazar. | ✅ **DONE** |
| 9 | **Tankın duvara sıkıştırdığı asker:** eski hata, düzelt. | ✅ **DONE** |
| 10 | **Denge ve süre:** savaşlar otomatik oynatılıp ölçülür. | ✅ **DONE** |
| 11 | **Son kontrol ve main'e alma:** bilgisayar ve telefon boyutunda deneme, sonra merge. | ✅ **DONE** |

## Adım 3: Yaralılar ve sefer ✅ bitti, main'de

Vurulanların çoğu ölmez, yaralanır. Arkadaşı sürükleyip getirir. Sağ kalanlar sonraki savaşa geçer, sefer beş savaş sürer.

| # | İş | Durum |
|---|---|---|
| 1 | **Yara:** vurulanların çoğu ölmez, yaralanır ve yerde kalır. | ✅ **DONE** |
| 2 | **Arkadaş:** sağ kalan arkadaşı yaralıyı sürükleyip geri hatta getirir. | ✅ **DONE** |
| 3 | **Sefer:** sağ kalanlar ve geri getirilenler sonraki savaşa geçer. Sefer beş savaş sürer. | ✅ **DONE** |

## Adım 4: Sahra topu ve topçu desteği ✅ bitti, main'de

Tankı avlayan bir Alman sahra topu ve savaş başına bir iki kez çağrılan kendi topçu ateşin.

| # | İş | Durum |
|---|---|---|
| 1 | **Sahra topu:** kuzeydeki Alman topu tankı görünce ateş eder. | ✅ **DONE** |
| 2 | **Topçu desteği:** savaş başına iki kez TOPÇU ile ateş çağrılır. | ✅ **DONE** |

---

## Adım 1: Mangalar ve ruh hali ✅ bitti, main'de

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

### Notlar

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

### Adım 2 denge ölçümü

Hazırlık hariç, biten savaşlar ortalama 3 dakika sürüyor. Savunma emri ve kuzey mevzisi kazanınca kayıp düşüyor.

| Oynayış | Kazanma | Ortalama kayıp | Ortalama süre |
|---|---|---|---|
| Hücum, sonra kendi haline bırak | %63 (16 savaş) | 29 | 173 sn |
| Hücum, kuzeye mevzi, savunma | %81 (16 savaş) | 23 | 174 sn |

### Denenmeyenler

- Gerçek telefon ve gerçek ekran kartı. Telefon boyutu ve parmak hareketleri taklit edilerek denendi.
