// Arabic / French / English. Switching is instant, no reload.

export const LANGS = ['ar', 'fr', 'en'];

const STRINGS = {
  ar: {
    docTitle: 'CODE LAB – تجربة الرقص ثلاثية الأبعاد',
    eyebrow: 'تجربة تفاعلية ثلاثية الأبعاد',
    title: 'إبدأ الرقص مع فريق Code Lab',
    subtitle: 'عشرة راقصين على منصة مضيئة، يهزّون الأكتاف على إيقاع الموسيقى. اضغط الزر وانضم إلى الحفلة.',
    cta: 'ابدأ الرقص الآن 💃',
    chipDancers: '10 راقصين', chipSync: 'متزامن مع الإيقاع', chipStage: 'منصة 3D',
    language: 'اللغة', themeLight: 'التبديل إلى الوضع الفاتح', themeDark: 'التبديل إلى الوضع الداكن',
    loading: 'نجهّز المنصة والراقصين…', analysing: 'نحلّل إيقاع الأغنية…',
    loadError: 'تعذّر تحميل المشهد ثلاثي الأبعاد.', webglError: 'متصفحك لا يدعم WebGL 2 اللازم لعرض المشهد ثلاثي الأبعاد.',
    retry: 'إعادة المحاولة', home: 'الصفحة الرئيسية',
    songTitle: 'اختر الأغنية',
    songText: 'اختر من القائمة، أو أضف أغنية من جهازك: تبقى محفوظة في متصفحك ولا تُرفع إلى أي مكان.',
    songDefault: 'الافتراضية', songAdd: 'إضافة أغنية من جهازك', songRemove: 'حذف الملف المحفوظ',
    songs: 'قائمة الأغاني', close: 'إغلاق',
    songBad: 'تعذّرت قراءة هذا الملف الصوتي. جرّب ملف MP3 أو M4A أو WAV.',
    play: 'تشغيل', pause: 'إيقاف مؤقت', back10: 'العودة 10 ثوانٍ', fwd10: 'التقدّم 10 ثوانٍ', musicOn: 'تشغيل الصوت', musicOff: 'كتم الصوت',
    volume: 'مستوى الصوت', camera: 'تغيير زاوية الكاميرا', fullscreen: 'ملء الشاشة', exitFullscreen: 'الخروج من ملء الشاشة',
    progress: 'تقدّم الأغنية',
    view_cinematic: 'كاميرا سينمائية', view_front: 'من الأمام', view_angle: 'من الجانب', view_high: 'من الأعلى',
    view_low: 'من الأسفل', view_women: 'فريق النساء', view_men: 'فريق الرجال',
    rotate: 'أدر هاتفك أفقياً لعرض أكبر',
    stageLabel: 'منصة رقص ثلاثية الأبعاد بعشرة راقصين',
  },
  fr: {
    docTitle: 'CODE LAB – Expérience de danse 3D',
    eyebrow: 'Expérience 3D interactive',
    title: 'Commencez à danser avec l’équipe Code Lab',
    subtitle: 'Dix danseurs sur une scène lumineuse, les épaules au rythme de la musique. Appuyez et rejoignez la fête.',
    cta: 'Dansez maintenant 💃',
    chipDancers: '10 danseurs', chipSync: 'Calé sur le rythme', chipStage: 'Scène 3D',
    language: 'Langue', themeLight: 'Passer au thème clair', themeDark: 'Passer au thème sombre',
    loading: 'Préparation de la scène et des danseurs…', analysing: 'Analyse du rythme de la chanson…',
    loadError: 'Impossible de charger la scène 3D.', webglError: 'Votre navigateur ne prend pas en charge WebGL 2, nécessaire à la scène 3D.',
    retry: 'Réessayer', home: 'Accueil',
    songTitle: 'Choisissez la chanson',
    songText: 'Choisissez dans la liste ou ajoutez une chanson de votre appareil : elle reste dans votre navigateur, rien n’est envoyé.',
    songDefault: 'Par défaut', songAdd: 'Ajouter une chanson de l’appareil', songRemove: 'Supprimer le fichier enregistré',
    songs: 'Liste des chansons', close: 'Fermer',
    songBad: 'Ce fichier audio est illisible. Essayez un MP3, M4A ou WAV.',
    play: 'Lecture', pause: 'Pause', back10: 'Reculer de 10 s', fwd10: 'Avancer de 10 s', musicOn: 'Activer le son', musicOff: 'Couper le son',
    volume: 'Volume', camera: 'Changer de vue', fullscreen: 'Plein écran', exitFullscreen: 'Quitter le plein écran',
    progress: 'Progression de la chanson',
    view_cinematic: 'Caméra cinéma', view_front: 'Face', view_angle: 'De côté', view_high: 'Vue haute',
    view_low: 'Vue basse', view_women: 'Les femmes', view_men: 'Les hommes',
    rotate: 'Tournez votre téléphone pour voir en grand',
    stageLabel: 'Scène de danse 3D avec dix danseurs',
  },
  en: {
    docTitle: 'CODE LAB – 3D Dance Experience',
    eyebrow: 'Interactive 3D experience',
    title: 'Start dancing with the Code Lab team',
    subtitle: 'Ten dancers on a glowing stage, shoulders shaking to the beat. Hit the button and join the party.',
    cta: 'Start dancing now 💃',
    chipDancers: '10 dancers', chipSync: 'Locked to the beat', chipStage: '3D stage',
    language: 'Language', themeLight: 'Switch to light theme', themeDark: 'Switch to dark theme',
    loading: 'Setting up the stage and the dancers…', analysing: 'Analysing the song’s beat…',
    loadError: 'The 3D scene could not be loaded.', webglError: 'Your browser does not support WebGL 2, which the 3D stage needs.',
    retry: 'Try again', home: 'Home',
    songTitle: 'Choose a song',
    songText: 'Pick from the list, or add a song from your device: it stays in your browser, nothing is uploaded.',
    songDefault: 'Default', songAdd: 'Add a song from your device', songRemove: 'Remove the saved file',
    songs: 'Song list', close: 'Close',
    songBad: 'This audio file could not be read. Try MP3, M4A or WAV.',
    play: 'Play', pause: 'Pause', back10: 'Back 10 seconds', fwd10: 'Forward 10 seconds', musicOn: 'Music on', musicOff: 'Music off',
    volume: 'Volume', camera: 'Change camera view', fullscreen: 'Fullscreen', exitFullscreen: 'Exit fullscreen',
    progress: 'Song progress',
    view_cinematic: 'Cinematic', view_front: 'Front', view_angle: 'Side angle', view_high: 'High angle',
    view_low: 'Low angle', view_women: 'Women’s side', view_men: 'Men’s side',
    rotate: 'Turn your phone sideways for a bigger view',
    stageLabel: '3D dance stage with ten dancers',
  },
};

const STORE = 'codelab.lang';
let current = 'ar';
const listeners = new Set();

const read = () => { try { return localStorage.getItem(STORE); } catch { return null; } };

export const lang = () => current;
export const t = (key) => STRINGS[current][key] ?? STRINGS.en[key] ?? key;
export const onLanguageChange = (fn) => listeners.add(fn);

export function setLanguage(next) {
  current = LANGS.includes(next) ? next : 'ar';
  try { localStorage.setItem(STORE, current); } catch { /* private mode */ }
  const root = document.documentElement;
  root.lang = current;
  root.dir = current === 'ar' ? 'rtl' : 'ltr';
  document.title = t('docTitle');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-label]')) {
    const text = t(el.dataset.i18nLabel);
    el.setAttribute('aria-label', text);
    if (el.matches('button, input, label')) el.title = text;
  }
  for (const button of document.querySelectorAll('[data-lang]')) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === current));
  }
  listeners.forEach((fn) => fn(current));
}

export function initI18n() {
  setLanguage(read() || 'ar');
  for (const button of document.querySelectorAll('[data-lang]')) {
    button.addEventListener('click', () => setLanguage(button.dataset.lang));
  }
}
