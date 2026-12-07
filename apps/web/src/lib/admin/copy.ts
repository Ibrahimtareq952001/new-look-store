/**
 * Every word of the admin, in one place (P5 plan, Task 4).
 *
 * Sources, word for word:
 * - the frozen admin boards (docs/spec/p2-admin-copy.md); the AI lines are in `ai` (P6);
 * - the "New copy" table that Ibrahim approved with the P5 plan.
 *
 * Templates are functions. Numbers are written with Arabic digits, as on the boards.
 */
import type { ErrorKey } from '@newlook/core/admin';

/** ٣ instead of 3, as on the boards. */
export const num = (n: number) => new Intl.NumberFormat('ar-EG', { useGrouping: false }).format(n);

/** "+٢٣", "−٤", "٠": a change, with its sign, in Arabic digits. */
export const signed = (n: number) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(-n)}` : num(0));

/** A size in Arabic digits, as on the boards: "36" → "٣٦"; letter sizes ("4XL") stay as they are. */
export const digits = (s: string) =>
  /^\d+$/.test(s) ? s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!) : s;

export const copy = {
  nav: {
    label: 'القائمة',
    products: 'المنتجات',
    add: 'إضافة',
    numbers: 'الأرقام',
    settings: 'الإعدادات',
  },

  list: {
    title: 'المنتجات',
    greeting: (name: string) => `أهلًا يا ${name}`,
    search: 'بحث',
    walkIn: 'زبون جه من النت',
    walkInToday: (n: number) => `النهارده: ${num(n)}`,
    newProduct: 'منتج جديد',
    sizeHint: 'دوس على المقاس عشان تقفله لو خلص، ودوس تاني عشان ترجّعه.',
    visible: 'ظاهر',
    hidden: 'مخفي',
    edit: 'تعديل',
    sizeAvailable: (size: string) => `${size} متوفر`,
    sizeClosed: (size: string) => `${size} خلصان`,
    translationMissing: 'ترجمة ناقصة',
    /** NLK-101 (approved 2026-12-07): the English is older than the Arabic; "ترجمة ناقصة" wins. */
    translationStale: 'الترجمة قديمة',
    searchPlaceholder: 'ابحث بالاسم أو الكود',
    noResults: 'مفيش منتج بالاسم ده',
    empty: 'لسه مفيش منتجات. دوس "منتج جديد" وابدأ.',
  },

  add: {
    title: 'منتج جديد',
    stepPhotos: 'خطوة ١ من ٢: الصور',
    stepDetails: 'خطوة ٢ من ٢: البيانات والمقاسات',
    cancel: 'إلغاء',
    back: 'رجوع',
    takePhoto: 'صوّر القطعة',
    pickPhotos: 'اختار صور من الموبايل',
    photosCount: (n: number) => `الصور (${num(n)})`, // "· اسحب عشان ترتّب" went with the drag (NLK-70)
    cover: 'الغلاف',
    tipsTitle: 'عشان الصورة تطلع حلوة',
    tips: [
      '• القطعة لوحدها، مفرودة أو على شماعة',
      '• نور نهار من الشباك، من غير فلاش',
      '• صورة قريبة للخامة والزراير',
    ],
    next: 'التالي',
    name: 'اسم المنتج',
    description: 'الوصف',
    type: 'النوع',
    chooseType: 'اختار النوع',
    colour: 'اللون',
    occasions: 'يناسب أنهي مناسبة؟',
    sizes: 'المقاسات',
    sizesAutoFilled: (type: string, system: string, from: string, to: string) =>
      `النوع ${type}، فالنظام ${system} والـ range ${from}–${to} اتملى لوحده. ضيّقه لو لازم.`,
    sizeSystem: 'نظام المقاسات',
    otherSystem: 'نظام تاني',
    from: 'من',
    to: 'لـ',
    availableNow: 'علّم على المتوفر دلوقتي من اللون ده:',
    price: 'السعر (ج.م)',
    optional: 'اختياري',
    material: 'الخامة',
    priceHint: 'لو السعر فاضي، الموقع هيكتب "اسأل عن السعر".',
    markNew: 'علّمه "جديد"',
    saveHidden: 'احفظه مخفي',
    publish: 'انشر على الموقع',
    /** In the frozen board's order. */
    occasionNames: [
      ['WORK', 'الشغل'],
      ['WEDDINGS', 'أفراح ومناسبات'],
      ['CASUAL', 'كاجوال'],
      ['WINTER', 'الشتا'],
    ],
    photoAlt: (n: number) => `صورة ${num(n)}`,
    systemLabel: (name: string, from: string, to: string) => `${name} ${digits(from)}–${digits(to)}`,
  },

  addColour: {
    title: 'لون جديد',
    sub: (product: string, code: string) => `${product} · ${code}`,
    back: 'رجوع',
    existing: 'الألوان الموجودة',
    photos: 'صور اللون الجديد',
    morePhotos: 'صوّر كمان',
    name: 'اسم اللون',
    available: (from: string, to: string) => `المتوفر من اللون ده (${from} لـ ${to})`,
    sizesFromProduct: 'المقاسات جاية من المنتج نفسه. لو عايز تغيّرها، غيّرها من صفحة المنتج.',
    submit: 'ضيف اللون',
  },

  translation: {
    sub: (code: string) => `${code} · الترجمة`,
    missingTitle: 'الترجمة الإنجليزي ناقصة',
    missingBody: 'المنتج ظاهر في /en بالبيانات العربي لحد ما تكمّلها. الحقول اللي فاضية عليها علامة.',
    nameEn: 'الاسم بالإنجليزي',
    descriptionEn: 'الوصف بالإنجليزي',
    materialEn: 'الخامة بالإنجليزي',
    colourEn: 'اسم اللون بالإنجليزي',
    reviewed: 'راجعته',
    missing: 'ناقصة',
    save: 'احفظ الترجمة',
    /** NLK-101 (approved 2026-12-07): the block when the English is older than the Arabic. */
    staleTitle: 'العربي اتغيّر بعد الترجمة',
    staleBody: 'راجع الإنجليزي، أو ترجمه تاني من العربي.',
    /** Its field tag, beside راجعته · ناقصة · اقتراح. */
    stale: 'قديمة',
    /** Its button, beside "ترجم تاني من العربي": the English still says what the Arabic says. */
    confirm: 'الترجمة لسه صح',
  },

  settings: {
    title: 'الإعدادات',
    siteClosedTitle: 'الموقع مقفول دلوقتي',
    siteClosedBody:
      'محدش يقدر يشوفه غير اللي معاه الباسورد، ومش ظاهر في جوجل. رقم واتساب حاليًا رقم إبراهيم للتجربة.',
    goLive: 'افتح الموقع للناس',
    goLiveHint: 'إبراهيم بس يقدر يدوس ده. هيطلب منك تأكيد، وهيغيّر رقم واتساب لرقم المحل.',
    shopDetails: 'بيانات المحل',
    whatsapp: 'رقم واتساب',
    address: 'العنوان',
    addressEn: 'العنوان بالإنجليزي',
    mapLink: 'لينك المحل على الخريطة',
    mapPlaceholder: 'الصق اللينك من جوجل ماب',
    hours: 'المواعيد',
    opens: 'بيفتح',
    closes: 'بيقفل',
    sameHours: 'نفس المواعيد كل يوم',
    accounts: 'الحسابات',
    owner: 'صاحب الحساب',
    editor: 'بيضيف ويعدّل',
    sizeSystems: 'أنظمة المقاسات',
    logout: 'تسجيل خروج',
    save: 'احفظ',
    siteOpen: 'الموقع مفتوح للناس',
    ownerOnly: 'إبراهيم بس يقدر يغيّر رقم واتساب.',
    // Task 8, not in the approved New copy table yet: for Ibrahim to approve before the merge.
    whatsappInvalid: 'اكتب رقم موبايل مصري، زي 01001234567',
    addressMissing: 'اكتب العنوان',
    addressEnMissing: 'اكتب العنوان بالإنجليزي',
    mapInvalid: 'اللينك لازم يبدأ بـ https://',
    hoursInvalid: 'ميعاد القفل لازم يختلف عن ميعاد الفتح',
  },

  goLive: {
    title: 'تفتح الموقع للناس؟',
    intro: 'ده يوم المفاجأة. اللي هيحصل لما تدوس "افتح":',
    number: (shop: string) => `الرقم هيتغيّر من رقم إبراهيم لرقم المحل ${shop}`,
    password: 'الباسورد هيتشال، وأي حد يقدر يفتح الموقع',
    google: 'الموقع هيبان في جوجل (noindex هيتشال، والـ sitemap هيشتغل)',
    counter: 'عدّاد الـ ٣ شهور هيبدأ من النهارده',
    typeToConfirm: 'اكتب افتح عشان تأكد',
    confirmWord: 'افتح',
    confirm: 'افتح الموقع للناس',
    cancel: 'لأ، مش دلوقتي',
    reversible: 'تقدر ترجّعه مقفول من نفس المكان في أي وقت.',
  },

  numbers: {
    title: 'الأرقام',
    period: 'المدة',
    week: 'الأسبوع ده',
    month: 'الشهر ده',
    sinceLaunch: 'من الإطلاق',
    goal: 'هدفنا: الزباين يبقوا الضعف خلال ٣ شهور',
    walkIns: 'زباين جم من النت',
    whatsapp: 'رسايل واتساب',
    visits: 'زيارات الموقع',
    listed: 'منتجات على الموقع',
    /** The change against the period before: "+٢٣ عن الشهر اللي فات" (frozen) / "… عن الأسبوع اللي فات". */
    vsBefore: (n: number, period: 'week' | 'month') =>
      `${signed(n)} ${period === 'week' ? 'عن الأسبوع اللي فات' : 'عن الشهر اللي فات'}`,
    /** Products added in the period: "+٨ الشهر ده" (frozen) / "+٨ الأسبوع ده". */
    addedIn: (n: number, period: 'week' | 'month') =>
      `${signed(n)} ${period === 'week' ? 'الأسبوع ده' : 'الشهر ده'}`,
    whatsappWeekly: 'رسايل واتساب كل أسبوع',
    week_n: (n: number) => `أسبوع ${num(n)}`,
    mostAsked: 'أكتر قطع الناس سألت عليها',
    messages: (n: number) => `${num(n)} رسالة`,
  },

  toast: {
    saved: 'اتحفظ ✓',
    published: 'اتنشر على الموقع ✓',
    addAnotherColour: 'ضيف لون تاني للمنتج ده',
    walkIn: 'اتسجّل ✓',
    undo: 'تراجع',
    offline: 'ماتحفظش، النت ضعيف. جرّب تاني.',
    /** NLK-101 (approved 2026-12-07): "الترجمة لسه صح" from a screen the database no longer matches. */
    translationChanged: 'ماتحفظش. اعمل تحديث للصفحة وجرّب تاني.',
  },

  error: {
    name: 'اكتب اسم المنتج',
    type: 'اختار النوع',
    occasion: 'اختار مناسبة واحدة على الأقل',
    colour: 'اكتب اسم اللون واختار دايرته',
    photo: 'ضيف صورة واحدة على الأقل',
    size: 'علّم على مقاس واحد متوفر على الأقل',
    price: 'السعر أرقام بس، من غير كسور',
    range: '"من" لازم يكون قبل "لـ"',
  } satisfies Record<ErrorKey, string>,

  photo: {
    tooBig: 'الصورة أكبر من ١٥ ميجا. اختار صورة أصغر.',
    type: 'الملف ده مش صورة نقدر نستخدمها. اختار صورة من الكاميرا أو المعرض.',
    failed: 'الصورة ماترفعتش.',
    retry: 'جرّب تاني',
    limit: '٨ صور كفاية للون الواحد',
    uploading: 'بترفع…',
    delete: 'امسح الصورة',
    // NLK-70, approved by Ibrahim 2026-12-06. ↑ and ↓ show only the arrow; these are their names.
    makeCover: 'خليها الغلاف',
    earlier: (n: number) => `قدّم صورة ${num(n)}`,
    later: (n: number) => `أخّر صورة ${num(n)}`,
  },

  colour: {
    swatch: 'لون الدايرة على الموقع',
    other: 'لون تاني',
  },

  english: {
    title: 'النسخة الإنجليزي (اختياري)',
    hint: 'لو سبتها فاضية، المنتج هيظهر في /en بالعربي.',
    name: 'Name',
    description: 'Description',
    material: 'Material',
    colour: 'Colour',
  },

  edit: {
    title: 'تعديل المنتج',
    colours: 'الألوان والصور',
    addColour: '+ لون جديد',
    deleteColour: 'امسح اللون ده',
    deleteColourConfirm: (color: string) => `تمسح اللون ${color} وصوره من الموقع؟`,
    visible: 'ظاهر على الموقع',
    save: 'احفظ التعديلات',
  },

  /** Suggestions from the photos (P6): the (AI, P6) lines of p2-admin-copy.md, at the line given. */
  ai: {
    preparing: 'بنجهّزلك الاسم والوصف…', // :37
    preparingHint: 'ممكن ياخد دقيقة. كمّل عادي، والاقتراحات هتظهر في الخطوة الجاية وإنت تراجعها.', // :37
    /** :47, either side of the bold tag: "الحقول اللي عليها **اقتراح** اتملت من الصور. …" */
    filled: ['الحقول اللي عليها', 'اتملت من الصور. راجعها وعدّل اللي مش مظبوط.'],
    tag: 'اقتراح', // :48, and "اسم اللون" on إضافة لون :74
    /** :54, the English section once a suggestion filled it (P5's title keeps "(اختياري)"). */
    englishTitle: 'النسخة الإنجليزي',
    autoTranslated: 'ترجمة تلقائية', // :54
    failedTitle: 'الاقتراحات ماشتغلتش المرة دي', // :103
    failedBody: 'مفيش مشكلة: الصور اتحفظت، واملا البيانات بإيدك عادي. أو جرّب الاقتراحات تاني.', // :103
    retry: 'جرّب تاني', // :103
    englishLater: 'الترجمة الإنجليزي هتتعمل لما الاقتراحات ترجع تشتغل، أو اكتبها بإيدك من "الترجمة".', // :106
    /** :58, the edit screen's English section (approved 2026-12-06): its own line, no title or body. */
    translationFailed: 'الترجمة ماشتغلتش المرة دي. اكتبها بإيدك، أو جرّب تاني.',
    translateAgain: 'ترجم تاني من العربي', // :56
    translateAgainHint: 'مش لازم تعدّل حاجة هنا. لو العربي اتغيّر، دوس "ترجم تاني".', // :57
    /** :121, on StateMissingTranslation; what it fills is tagged "اقتراح" (`tag`, :123). */
    translateMissing: 'ترجم الناقص',
  },

  /** Cleaned photos (P6): the (AI, P6) lines of p2-admin-copy.md, at the line given. */
  styled: {
    /** :36, on each photo (lib/admin/styled.ts, photoTag). */
    tag: { cleaned: 'اتنضّفت', original: 'صورة أصلية', cleaning: 'بتتنضّف…' },
    /** StateBadImage's header sub-line, :111: "الصور · اللون أبيض". */
    badSub: (colour: string) => `الصور · اللون ${colour}`,
    badTitle: 'لون القطعة اتغيّر بعد المعالجة', // :112
    // :112 without its example sentence (_القميص الأبيض طلع مايل للرمادي._): which way the colour
    // moved can't be worked out (preflight B9); it waits for NLK-98, after launch (decisions 2026-12-06).
    badBody: 'استخدم الصورة الأصلية، أو جرّب المعالجة تاني.',
    original: 'الأصلية', // :113
    originalHint: 'خلفية المحل، بس اللون صح', // :113
    // :114 "بعد المعالجة / اللون مش مظبوط" (AI, P6; approved 2026-12-06): the rejected styled copy (Task 9b).
    rejected: 'بعد المعالجة',
    rejectedHint: 'اللون مش مظبوط',
    useOriginal: 'استخدم الأصلية', // :115
    restyle: 'جرّب المعالجة تاني', // :115
    /**
     * "جرّب المعالجة تاني" or a photo's "جرّب تاني" with the worker down: nothing on the photo changes
     * (approved 2026-12-07, docs/decisions.md 35110ee). A press that never got an answer stays toast.offline.
     */
    unavailable: 'المعالجة مش متاحة دلوقتي. جرّب تاني بعد شوية.',
    delete: 'امسح الصورة دي', // :115
    note: 'الصورة الأصلية بتتحفظ دايمًا ومابتتمسحش. النظام بيقارن لون القطعة قبل وبعد، ولو الفرق كبير بيظهر التنبيه ده.', // :116
  },

  confirm: {
    yes: 'امسح',
    no: 'لأ',
  },

  form: {
    unsavedLeave: 'فيه حاجات ماتحفظتش. تخرج؟',
    restored: 'رجّعنا اللي كنت كاتبه.',
    leave: 'اخرج',
  },

  accounts: {
    add: '+ حساب جديد',
    name: 'الاسم',
    username: 'اسم المستخدم',
    password: 'كلمة السر',
    newPassword: 'كلمة سر جديدة',
    close: 'اقفل الحساب ده',
    closeConfirm: (name: string) => `تقفل حساب ${name}؟ هيخرج من كل الموبايلات.`,
    passwordShort: 'كلمة السر ١٠ حروف على الأقل',
    usernameTaken: 'اسم المستخدم ده متاخد',
    // Task 8, waiting for Ibrahim's approval (see settings above).
    nameMissing: 'اكتب الاسم',
    usernameInvalid: 'اسم المستخدم حروف إنجليزي صغيرة وأرقام، من ٣ لـ ٣٠ حرف',
  },

  sizes: {
    title: 'أنظمة المقاسات',
    add: '+ نظام جديد',
    name: 'اسم النظام',
    values: 'المقاسات بالترتيب، وبينهم فاصلة',
    hint: 'مثلًا: 28, 29, 30',
    invalid: 'فيه مقاس مكرر أو فاضي',
    nameMissing: 'اكتب اسم النظام',
    save: 'ضيف النظام',
    inUse: 'النظام ده مستخدم في منتجات، فمش بيتعدّل.',
  },
} as const;
