import type {
  CollectorScript,
  GlossaryItem,
  LetterTemplate,
  QaCard,
  SosContact,
  VideoLesson,
} from '../types.ts';

export const QA_CARDS: QaCard[] = [
  {
    id: 'qa-spouse',
    category: 'Oila va qarz',
    question: 'Er yoki xotinning kredit qarzi ikkinchi tomonga majburiy o‘tadimi?',
    shortAnswer: 'Yo‘q, agar siz kafil bo‘lmagan bo‘lsangiz va mablag‘ oila ehtiyojiga ishlatilgani sudda isbotlanmagan bo‘lsa.',
    details: [
      'Oila kodeksining 44-moddasiga ko‘ra, er yoki xotinning shaxsiy majburiyatlari bo‘yicha undiruv avvalo faqat o‘sha shaxsning o‘z mulkiga qaratiladi.',
      'Umumiy mulkdan faqat qarzdorning ulushigagina undiruv qaratilishi mumkin.',
      'Kredit faqat er-xotinning ikkalasi rozilik berganida yoki sud qarz oilaning umumiy manfaati uchun olinganini aniqlaganida umumiy qarz deb topiladi.',
    ],
    sourceTitle: 'O‘zR Oila kodeksi, 44-modda (Lex.uz)',
    sourceUrl: 'https://lex.uz/docs/104720',
    date: '2026-12-01',
  },
  {
    id: 'qa-guarantor',
    category: 'Kafillik',
    question: 'Men kafil (poruchitel) bo‘lganman — qarzni baribir men to‘lashim shartmi?',
    shortAnswer: 'Qarzdor to‘lamasa, kafil ham solidar (teng) javobgar bo‘ladi, lekin to‘lagan pulni qarzdordan regress tartibida undirish huquqiga ega.',
    details: [
      'Fuqarolik kodeksining 292–296-moddalariga binoan, agar shartnomada subsidiar javobgarlik ko‘rsatilmagan bo‘lsa, kafil asosiy qarzdor bilan baravar javob beradi.',
      'Muhim himoya: agar bank kafilning yozma roziligisiz kredit muddati yoki foizini oshirib yuborsa, kafillik bekor bo‘lishi mumkin (FK 298-modda).',
      'Qarzni to‘lab bergan kafil barcha hujjatlarni olib, sud orqali asosiy qarzdordan to‘liq summani qaytarib olishga haqli.',
    ],
    sourceTitle: 'O‘zR Fuqarolik kodeksi, 292–298-moddalar (Lex.uz)',
    sourceUrl: 'https://lex.uz/docs/111189',
    date: '2026-12-01',
  },
  {
    id: 'qa-penalty-stop',
    category: 'Penya va sud',
    question: 'Sud qarori chiqqandan keyin bank yana penya va foiz hisoblashda davom etadimi?',
    shortAnswer: 'Sud shartnomani bekor qilganda yoki qat’iy summani belgilaganda, cheksiz penya hisoblash to‘xtatiladi va ortiqcha penya kamaytiriladi.',
    details: [
      'Markaziy bank talablariga va FK 326-moddasiga ko‘ra, sud nomutanosib ravishda katta penyani asosiy qarzga qarab sezilarli kamaytirish huquqiga ega.',
      'Amaldagi qonunchilikka muvofiq, kredit bo‘yicha yillik jami jarima va penyalar qonuniy cheklovlardan oshib ketishi mumkin emas.',
      'Agar sud ijro varaqasida qat’iy summa ko‘rsatilgan bo‘lsa, bank yoki MIB undan ortiqcha mustaqil jarima qo‘sha olmaydi.',
    ],
    sourceTitle: 'Fuqarolik kodeksi 326-modda · cbu.uz nizomlari',
    sourceUrl: 'https://cbu.uz/oz/consumer-protection/',
    date: '2026-12-05',
  },
  {
    id: 'qa-single-home',
    category: 'Yagona uy',
    question: 'Bank qarzi uchun oilaning yagona yashash uyini tortib olishlari mumkinmi?',
    shortAnswer: 'Agar uy garov (ipoteka) qilib qo‘yilmagan bo‘lsa, yagona yashash uyini undirishga qonuniy cheklovlar mavjud.',
    details: [
      '“Sud hujjatlari va boshqa organlar hujjatlarini ijro etish to‘g‘risida”gi qonunga ko‘ra, qarzdorning va uning oila a’zolarining yagona doimiy yashash joyiga (garovga qo‘yilmagan bo‘lsa) undiruv qaratilmaydi.',
      'Biroq uy kredit uchun rasman garovga (ipotekaga) qo‘yilgan bo‘lsa, sud qarori bilan auksionga chiqarilishi mumkin.',
      'Shuning uchun iste’mol yoki biznes qarzi uchun yagona uyni garovga qo‘yishdan oldin ikki marta o‘ylab ko‘ring.',
    ],
    sourceTitle: 'O‘zR Qonuni, 258-II-son (Lex.uz)',
    sourceUrl: 'https://lex.uz/docs/26477',
    date: '2026-12-03',
  },
  {
    id: 'qa-collateral-value',
    category: 'Garov bahosi',
    question: 'Garovdagi mulk yoki mashina bozor narxidan arzon sotib yuborilsa nima qilish kerak?',
    shortAnswer: 'Qarzdor mustaqil qayta baholashni talab qilish va auksion narxi bo‘yicha sudga e’tiroz bildirish huquqiga ega.',
    details: [
      'Boshlang‘ich savdo narxi litsenziyaga ega mustaqil baholovchi hisoboti asosida belgilanishi shart.',
      'Baholash hisoboti haqiqiy bozor qiymatidan keskin past bo‘lsa, uni 10 kun ichida sud tartibida nizolash mumkin.',
      'Mulk sotilgandan keyin qarz yopilib ortib qolgan mablag‘ albatta qarzdorning o‘ziga qaytariladi.',
    ],
    sourceTitle: 'Ipoteka to‘g‘risidagi qonun · Lex.uz',
    sourceUrl: 'https://lex.uz/docs/1063359',
    date: '2026-12-04',
  },
];

export const LETTER_TEMPLATES: LetterTemplate[] = [
  {
    id: 'tpl-restructure',
    title: 'Qarzni restrukturizatsiya qilish (muddatni uzaytirish)',
    purpose: 'Daromad kamayganda oylik to‘lovni pasaytirish uchun',
    legalBasis: 'cbu.uz bank xizmatlari iste’molchilari bilan o‘zaro munosabatlar talabi',
    body: `[Bank nomi] Boshqaruvi Raisiga
Murojaatchi: [F.I.Sh.]
Pasport / JShShIR: [Ma’lumot]
Telefon: [+998 __ ___-__-__]
Shartnoma raqami va sanasi: [Raqam, sana]

ARIZA
(Kredit shartlarini qayta ko‘rib chiqish / restrukturizatsiya to‘g‘risida)

Men [sana] kuni bank bilan [summa] so‘m miqdorida kredit shartnomasi tuzganman. Hozirgi vaqtda moliyaviy ahvolim vaqtincha yomonlashganligi sababli (sababi: [ishdan bo‘shash / kasallik / daromad kamayishi]), oylik to‘lovlarni o‘z vaqtida to‘liq amalga oshirishda qiyinchilikka duch kelmoqdaman.

Qarzni to‘lashdan bosh tortmayman. Shu munosabat bilan, O‘zbekiston Respublikasi Markaziy bankining iste’molchilar huquqlarini himoya qilish bo‘yicha tavsiyalariga tayangan holda, kredit muddatini [__] oyga uzaytirish (yoki [__] oy imtiyozli davr belgilash) hamda jarima-penyalarni muzlatishni so‘rayman.

Javobni yozma shaklda [manzil / email] ga yuborishingizni so‘rayman.
Ilova: daromad kamayganini tasdiqlovchi hujjatlar.

Sana: [__ . __ . 202_]          Imzo: _______________`,
  },
  {
    id: 'tpl-penalty-cancel',
    title: 'Asossiz penya va jarimalarni bekor qilish / kamaytirish',
    purpose: 'Kechikish jarimasi haddan tashqari oshib ketganda',
    legalBasis: 'O‘zR Fuqarolik kodeksi, 326-modda',
    body: `[Bank nomi] Rahbariyatiga
Murojaatchi: [F.I.Sh.]
Shartnoma raqami: [Raqam]
Telefon: [+998 __ ___-__-__]

ARIZA
(Penya va jarimalarni qayta hisoblash va kamaytirish to‘g‘risida)

Men [raqam]-sonli kredit shartnomasi bo‘yicha asosiy qarz va foizlarni to‘lab borishga harakat qilmoqdaman. Biroq hisoblangan penya va jarimalar summasi [summa] so‘mga yetgan bo‘lib, bu majburiyat buzilishining oqibatlariga nisbatan nomutanosibdir.

O‘zbekiston Respublikasi Fuqarolik kodeksining 326-moddasiga muvofiq, neustoyka (penya) haddan tashqari katta bo‘lganda uni kamaytirish mumkin. Shuningdek, menga asosiy qarz, foiz va penyaning batafsil hisob-kitob (vypiska) jadvalini taqdim etishingizni hamda hisoblangan penya summasini bekor qilish / kamaytirish masalasini ko‘rib chiqishingizni so‘rayman.

Yozma asoslantirilgan javobni qonunda belgilangan 15 kunlik muddatda taqdim etishingizni so‘rayman.

Sana: [__ . __ . 202_]          Imzo: _______________`,
  },
  {
    id: 'tpl-cbu-complaint',
    title: 'Markaziy bankka shikoyat (noqonuniy bosim yoki yashirin to‘lov)',
    purpose: 'Bank xodimi qonunni buzganda yoki yozma javob bermaganda',
    legalBasis: '“Banklar va bank faoliyati to‘g‘risida”gi Qonun · cbu.uz',
    body: `O‘zbekiston Respublikasi Markaziy bankining
Bank xizmatlari iste’molchilarining huquqlarini himoya qilish xizmatiga

Murojaatchi: [F.I.Sh.]
Manzil va telefon: [Manzil, +998 __ ___-__-__]
Bank nomi va filiali: [Bank nomi]

SHIKOYAT

[Bank nomi] ning [filial/xodim] tomonidan menga nisbatan quyidagi qonunbuzilish holati sodir etildi:
[Vaziyatni qisqa va aniq yozing: masalan, ruxsatsiz qo‘shimcha sug‘urta qo‘shildi / qarindoshlarimga qo‘ng‘iroq qilib bosim o‘tkazildi / yozma arizamga javob berilmadi / yashirin komissiya ushlandi].

Murojaatim bo‘yicha bankka [sana] kuni yozma ariza topshirganman, biroq masala hal etilmadi.

Mazkur holatga huquqiy baho berish, bankka nisbatan qonuniy chora ko‘rish va buzilgan iste’molchilik huquqlarimni tiklashda amaliy yordam berishingizni so‘rayman.
Ilovalar: shartnoma nusxasi, cheklar, skrinshotlar/yozishmalar.

Sana: [__ . __ . 202_]          Imzo: _______________`,
  },
  {
    id: 'tpl-katm-dispute',
    title: 'KATM kredit tarixidagi xatoni tuzatish so‘rovi',
    purpose: 'Yopilgan kredit tarixda hali ham ochiq turgan bo‘lsa',
    legalBasis: '“Kredit axboroti almashinuvi to‘g‘risida”gi Qonun',
    body: `[Bank nomi] ga
(Nusxasi: “Kredit-axborot tahliliy markazi” kredit byurosiga)

Murojaatchi: [F.I.Sh.]
JShShIR: [14 raqam]
Telefon: [+998 __ ___-__-__]

ARIZA
(Kredit tarixidagi ma’lumotni yangilash va xatoni tuzatish to‘g‘risida)

Men [bank] dan olingan [raqam]-sonli kreditni [sana] kuni to‘liq yopganman va qarz qoldig‘i mavjud emasligi haqidagi ma’lumotnomaga egaman. Biroq KATM kredit hisobotimda ushbu kredit hanuz [ochiq / muddati o‘tgan] sifatida aks etmoqda.

“Kredit axboroti almashinuvi to‘g‘risida”gi qonun talablariga muvofiq, kredit tarixidagi noto‘g‘ri ma’lumotlarni zudlik bilan tuzatib, KATM bazasiga yangilangan axborot yuborishingizni hamda menga tasdiqnoma taqdim etishingizni so‘rayman.

Ilova: kredit yopilgani haqida ma’lumotnoma va KATM hisoboti ko‘chirmasi.

Sana: [__ . __ . 202_]          Imzo: _______________`,
  },
];

export const GLOSSARY_ITEMS: GlossaryItem[] = [
  {
    term: 'Annuitet to‘lov',
    short: 'Har oyda bir xil summa',
    explanation: 'Kredit muddati davomida har oyda deyarli bir xil summa to‘lanadi. Dastlabki oylarda to‘lovning katta qismi foizga, oxirgi oylarda esa asosiy qarzga ketadi. Umumiy ortiqcha to‘lov Differensialga qaraganda biroz ko‘proq bo‘ladi.',
  },
  {
    term: 'Differensial to‘lov',
    short: 'Oyma-oy kamayib boruvchi to‘lov',
    explanation: 'Asosiy qarz har oyda teng bo‘linadi, foiz esa qolgan qoldiqqa hisoblanadi. Boshida to‘lov og‘irroq, lekin oyma-oy kamayadi va bankka jami kamroq foiz to‘laysiz.',
  },
  {
    term: 'YSF / IRR (Samarali foiz)',
    short: 'Haqiqiy yillik xarajat',
    explanation: 'Shartnomada yozilgan nominal foizdan farqli o‘laroq, barcha komissiya, sug‘urta va nasiya ustamalarini hisobga olgan haqiqiy yillik qimmatlashuv stavkasi.',
  },
  {
    term: 'Qarz yuki ko‘rsatkichi (DBR)',
    short: 'Markaziy bankning 50% me’yori',
    explanation: 'Barcha oylik kredit to‘lovlaringizning rasmiy oylik daromadingizga nisbati. 50% dan oshsa, oila byudjeti xavfli zonaga kiradi va yangi kredit berish cheklanadi.',
  },
  {
    term: 'KATM kredit tarixi',
    short: 'Moliyaviy ishonchlilik reytingi',
    explanation: 'Barcha banklar va MMTlardagi kreditlar hamda to‘lov intizomingiz saqlanadigan yagona baza. O‘zingizga kredit olishga taqiq (stop-kredit) qo‘yishingiz mumkin.',
  },
  {
    term: 'Kafil (Poruchitel)',
    short: 'Teng javobgar shaxs',
    explanation: 'Asosiy qarzdor to‘lamasa, uning o‘rniga bank oldida majburiyatni bajaruvchi shaxs. Imzolashdan oldin summa va muddatni tekshirish juda muhim.',
  },
  {
    term: 'Restrukturizatsiya',
    short: 'Kredit shartlarini yengillashtirish',
    explanation: 'Qarzdor vaqtincha qiynalganda bank bilan kelishgan holda kredit muddatini uzaytirish, imtiyozli davr olish yoki oylik to‘lovni kamaytirish.',
  },
  {
    term: 'Imtiyozli davr (Grace period)',
    short: 'Faqat foiz yoki 0% davr',
    explanation: 'Boshlang‘ich oylar davomida asosiy qarzni to‘lamay turish imkoniyati. Kredit kartalarda bu davr to‘liq yopilsa foizsiz bo‘lishi mumkin.',
  },
];

export const VIDEO_LESSONS: VideoLesson[] = [
  {
    id: 'vid-1',
    title: 'Annuitet va Differensial: qaysi birida millionlab so‘m tejaysiz?',
    duration: '04:20',
    topic: 'Foiz va jadval',
    summary: '100 mln so‘mlik kredit misolida ikki to‘lov usulining farqi va muddatidan oldin qisman yopish strategiyasi.',
    keyTakeaways: [
      'Differensial usulda birinchi oylardagi yuk yuqoriroq bo‘lsa ham, umumiy ortiqcha to‘lov kamroq chiqadi.',
      'Annuitetda kreditni birinchi yilda qisman muddatidan oldin yopish eng katta tejamkorlik beradi.',
      'Bankda “muddatni qisqartirish” va “oylik to‘lovni kamaytirish” variantlarini har doim taqqoslang.',
    ],
    thumbnail: '/src/assets/images/video_thumb_interest_1798143843993.jpg',
  },
  {
    id: 'vid-2',
    title: 'Kollektor yoki bank xodimi bosim qilsa: qonuniy 5 qoida',
    duration: '05:10',
    topic: 'Huquqiy himoya',
    summary: 'Tungi qo‘ng‘iroqlar, qarindoshlarga xabar berish va tahdidlarga nisbatan qonuniy javob berish tartibi.',
    keyTakeaways: [
      'Suhbat boshida xodimning F.I.Sh., lavozimi va rasmiy hujjat raqamini so‘rang.',
      'Qarzdorlikka aloqasi bo‘lmagan uchinchi shaxslarga ma’lumot berish bank sirini buzish hisoblanadi.',
      'Barcha muloqotni yozma (ariza/Telegram/email) shaklda saqlang va cbu.uz ga murojaat qiling.',
    ],
    thumbnail: '/src/assets/images/video_thumb_rights_1798143843495.jpg',
  },
  {
    id: 'vid-3',
    title: '“0% nasiya” ortida aslida necha foiz yashiringan?',
    duration: '03:45',
    topic: 'Nasiya tahlili',
    summary: 'Telefon va maishiy texnikani bo‘lib to‘lashga olganda IRR (Newton-Raphson) orqali haqiqiy narxni aniqlash.',
    keyTakeaways: [
      'Bozordagi naqd narx bilan nasiya summasi orasidagi farq aslida yashirin foiz ustamasidir.',
      '12 oylik 30% ustama ko‘pincha yillik 50%–65% samarali bank foiziga teng bo‘lib chiqadi.',
      'Xarid qilishdan oldin KreditRadar “Nasiya tahlili” bo‘limida real YSF ni tekshiring.',
    ],
    thumbnail: '/src/assets/images/video_thumb_installment_1798143841377.jpg',
  },
];

export const SOS_CONTACTS: SosContact[] = [
  {
    id: 'sos-cbu',
    name: 'O‘zR Markaziy banki ishonch telefoni',
    role: 'Bank va MMT ustidan asosiy nazorat organi',
    phone: '712000044',
    phoneDisplay: '71 200-00-44',
    url: 'https://cbu.uz/oz/consumer-protection/',
    urlLabel: 'cbu.uz sahifasi',
    description: 'Noqonuniy komissiya, yashirin sug‘urta, bosim yoki arizaga javob bermaslik holatlari bo‘yicha 1-raqamli manzil.',
    accent: '#1E3A8A',
  },
  {
    id: 'sos-katm',
    name: 'KATM — Kreditga o‘z-o‘zini taqiqlash',
    role: 'Kredit tarixi va firibgarlikdan himoya',
    url: 'https://my.gov.uz/oz/service/1191',
    urlLabel: 'my.gov.uz orqali taqiq',
    description: 'Nomingizga ruxsatsiz onlayn kredit rasmiylashtirilmasligi uchun bepul kredit taqiqini (stop-kredit) yoqib qo‘ying.',
    accent: '#0F766E',
  },
  {
    id: 'sos-mib',
    name: 'Majburiy ijro byurosi (MIB)',
    role: 'Sud qarori va ijro ishlari bo‘yicha tekshiruv',
    phone: '1107',
    phoneDisplay: '1107',
    url: 'https://mib.uz',
    urlLabel: 'mib.uz portali',
    description: 'Qarzdorlik mavjudligi, chet elga chiqish taqiqi va noqonuniy undiruv yuzasidan rasmiy ma’lumot olish.',
    accent: '#334155',
  },
  {
    id: 'sos-consumer',
    name: 'Raqobat va iste’molchilar huquqlarini himoya qilish qo‘mitasi',
    role: 'Aldovli reklama va nasiya do‘konlari ustidan nazorat',
    phone: '1159',
    phoneDisplay: '1159',
    url: 'https://raqobat.gov.uz',
    urlLabel: 'raqobat.gov.uz',
    description: 'Sifatsiz tovar, “0%” aldovli reklama va shartnomada yozilmagan ustamalar bo‘yicha murojaat.',
    accent: '#B45309',
  },
];

export const COLLECTOR_SCRIPTS: CollectorScript[] = [
  {
    id: 'scr-relative',
    situation: 'Qarindosh yoki ishxonangizga qo‘ng‘iroq qilishsa',
    legalNote: 'Bank siri va shaxsiy ma’lumotlar to‘g‘risidagi qonun',
    script: 'Iltimos, to‘liq F.I.Sh., lavozimingiz va qaysi tashkilotdan qo‘ng‘iroq qilayotganingizni ayting. Men ushbu suhbatni qayd etyapman. Qarzdorlik masalasini faqat men bilan va qonuniy yozma tartibda hal qilasiz. Uchinchi shaxslarga (qarindoshlarim yoki ishxonamga) mening kredit ma’lumotlarimni oshkor qilish bank sirini buzish hisoblanadi. Takrorlansa, Markaziy bank (71 200-00-44) va prokuraturaga yozma shikoyat kiritaman.',
  },
  {
    id: 'scr-threat',
    situation: 'Qo‘rqitish, tahdid yoki “hozir uyingizga kelamiz” deyishsa',
    legalNote: 'Jismoniy bosim va noqonuniy kirish taqiqlanadi',
    script: 'Menga bosim o‘tkazish va tahdid qilish huquqingiz yo‘q. Siz sud ijrochisi (MIB) emassiz va uyimga ruxsatimsiz kirishga haqqingiz yo‘q. Qarz bo‘yicha barcha talablaringizni faqat rasmiy yozma xat yoki sud tartibida yuboring. Ushbu qo‘ng‘iroq yozib olingan taqdirda Markaziy bank va ichki ishlar organlariga taqdim etaman.',
  },
  {
    id: 'scr-night',
    situation: 'Kechqurun yoki dam olish kunlari bezovta qilishsa',
    legalNote: 'Iste’molchilar huquqlari va axloqiy muloqot me’yori',
    script: 'Kechki vaqtda va dam olish kunlari shaxsiy hayotimni bezovta qilmasligingizni so‘rayman. Faqat ish vaqtida va yozma rasmiy xabarnoma orqali aloqaga chiqing. Hozir men bilan gaplashish o‘rniga qarzdorlikning batafsil hisob-kitobini (asosiy qarz, foiz, penya) yozma shaklda yuboring.',
  },
  {
    id: 'scr-no-docs',
    situation: 'Qaysi shartnoma ekanligini aytmay, shoshilinch pul so‘rashsa',
    legalNote: 'Yozma talabnoma va asosnoma olish huquqi',
    script: 'Og‘zaki talab asosida hech qanday karta yoki shaxsiy hisobga pul o‘tkazmayman. Menga kredit shartnomasi raqami, rasmiy qarz qoldig‘i (vypiska) va bankning rasmiy rekvizitlarini pochta yoki shaxsiy kabinet orqali yuboring. Tekshirib bo‘lgach, rasmiy javob beraman.',
  },
];
