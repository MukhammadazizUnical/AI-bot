import { LanguageCode } from '../shared/app-config';

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  uz: 'Uzbek',
  ru: 'Russian',
  en: 'English',
  kz: 'Kazakh',
};

const messages: Record<
  LanguageCode,
  {
    askLanguage: string;
    invalidLanguage: string;
    askQuestion: string;
    languageUpdated: string;
    languageHint: string;
    commandsHelp: string;
    greetingHelp: string;
    cannotHelp: string;
    docsSyncing: string;
    temporaryError: string;
  }
> = {
  uz: {
    askLanguage: 'Tilni tanlang: Uzbek, Russian, English, Kazakh.',
    invalidLanguage:
      'Iltimos, quyidagilardan birini tanlang: Uzbek, Russian, English, Kazakh.',
    askQuestion: 'Qaysi savolni bermoqchisiz?',
    languageUpdated: 'Til yangilandi.',
    languageHint: 'Tilni o`zgartirish uchun /language buyrug`idan foydalaning.',
    commandsHelp:
      'Buyruqlar:\n/start - botni boshlash\n/language - tilni almashtirish\n/help - yordam',
    greetingHelp:
      'Salom! Men hujjatlar asosida javob beraman. Iltimos, mahsulot bo`yicha aniq savol yuboring.',
    cannotHelp:
      'Men sizni qo`llab-quvvatlash xizmatiga yo`naltiraman, ular tez orada javob beradi.',
    docsSyncing:
      'Hujjatlar yuklanmoqda. Iltimos, 20-30 soniyadan keyin savolni qayta yuboring.',
    temporaryError:
      'Vaqtinchalik xatolik yuz berdi. Iltimos, birozdan so`ng qayta urinib ko`ring.',
  },
  ru: {
    askLanguage: 'Выберите язык: Uzbek, Russian, English, Kazakh.',
    invalidLanguage:
      'Пожалуйста, выберите один из вариантов: Uzbek, Russian, English, Kazakh.',
    askQuestion: 'Какой вопрос вы хотите задать?',
    languageUpdated: 'Язык обновлен.',
    languageHint: 'Чтобы сменить язык, используйте команду /language.',
    commandsHelp:
      'Команды:\n/start - начать\n/language - сменить язык\n/help - помощь',
    greetingHelp:
      'Здравствуйте! Я отвечаю на основе документации. Пожалуйста, задайте конкретный вопрос по продукту.',
    cannotHelp:
      'Я перенаправляю вас в поддержку, они ответят вам как можно скорее.',
    docsSyncing:
      'Документация загружается. Пожалуйста, повторите вопрос через 20-30 секунд.',
    temporaryError: 'Временная ошибка. Пожалуйста, попробуйте немного позже.',
  },
  en: {
    askLanguage: 'Choose language: Uzbek, Russian, English, Kazakh.',
    invalidLanguage: 'Please choose one of: Uzbek, Russian, English, Kazakh.',
    askQuestion: 'What question do you want to ask?',
    languageUpdated: 'Language updated.',
    languageHint: 'Use /language to change language anytime.',
    commandsHelp:
      'Commands:\n/start - start bot\n/language - change language\n/help - help',
    greetingHelp:
      'Hi! I answer from the documentation. Please ask a specific product question.',
    cannotHelp:
      'I redirect you to support, they will answer as soon as possible.',
    docsSyncing: 'Documentation is syncing. Please ask again in 20-30 seconds.',
    temporaryError: 'Temporary issue happened. Please try again soon.',
  },
  kz: {
    askLanguage: 'Тілді таңдаңыз: Uzbek, Russian, English, Kazakh.',
    invalidLanguage:
      'Өтінеміз, келесі нұсқалардың бірін таңдаңыз: Uzbek, Russian, English, Kazakh.',
    askQuestion: 'Қандай сұрақ қойғыңыз келеді?',
    languageUpdated: 'Тіл жаңартылды.',
    languageHint: 'Тілді өзгерту үшін /language пәрменін қолданыңыз.',
    commandsHelp:
      'Пәрмендер:\n/start - бастау\n/language - тілді өзгерту\n/help - көмек',
    greetingHelp:
      'Сәлем! Мен құжаттамаға сүйеніп жауап беремін. Өнім бойынша нақты сұрақ жіберіңіз.',
    cannotHelp:
      'Мен сізді қолдау қызметіне бағыттаймын, олар жақын арада жауап береді.',
    docsSyncing:
      'Құжаттама жүктелуде. Сұрағыңызды 20-30 секундтан кейін қайта жіберіңіз.',
    temporaryError:
      'Уақытша қате орын алды. Өтінеміз, сәл кейінірек қайта көріңіз.',
  },
};

export function resolveLanguage(input: string): LanguageCode | null {
  const normalized = input.trim().toLowerCase();

  if (['uzbek', 'uz', 'uzb'].includes(normalized)) return 'uz';
  if (['russian', 'ru', 'rus', 'русский'].includes(normalized)) return 'ru';
  if (['english', 'en', 'eng'].includes(normalized)) return 'en';
  if (['kazakh', 'kz', 'kk', 'қазақша', 'казахский'].includes(normalized)) {
    return 'kz';
  }

  return null;
}

export function languageOptions(): string[] {
  return Object.values(LANGUAGE_LABELS);
}

export function t(
  language: LanguageCode,
  key: keyof (typeof messages)['en'],
): string {
  return messages[language][key];
}
