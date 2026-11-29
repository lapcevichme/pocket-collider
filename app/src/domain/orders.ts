// Pure TypeScript Quantum Orders, sarcastic offline Judge, Penalty Scenarios, and physical performance selector.
// Zero external npm imports, zero LeCodes SDK globals, no Intl/localeCompare, no top-level await.

import { JUDGE_PATIENCE } from './constants'
import type {
  Condition,
  ElementDef,
  JudgeApiRequest,
  JudgeApiResponse,
  JudgeAttemptContext,
  JudgeReactionTag,
  OrderDef,
  PenaltyScenarioDef,
  PenaltyScenarioId,
  PerformanceEffectDef,
  PerformanceEffectId,
  ReactionTransport,
} from './types'

export const QUANTUM_ORDERS: readonly OrderDef[] = [
  // Guided #1 (index 0): fun non-office kitchen order
  {
    id: 'ord_01_spider',
    caller: 'Кухонный десант',
    prompt: 'На кухне паук размером с тапок! Обезвредь его, только не сожги квартиру!',
    shortPrompt: 'Паук на кухне — обезвредь без пожара',
    hintMode: 'impact',
    category: 'kitchen',
    preferredBehaviors: ['repel', 'time_slow', 'orbit'],
    preferredKeywords: [
      'ветер',
      'ураган',
      'волн',
      'тапок',
      'пылесос',
      'кот',
      'айсберг',
      'лед',
      'грязь',
      'щит',
      'туман',
      'швабр',
    ],
    antiKeywords: ['пожар', 'пепел', 'лава', 'взрыв', 'смерч', 'вулкан'],
  },
  // Guided #2 (index 1): fun non-office animal order
  {
    id: 'ord_02_cat_3am',
    caller: 'Сонный кошатник',
    prompt: 'Время 03:17, кот орёт и требует открыть дверь в шкаф и в Астрал. Угомони зверя!',
    shortPrompt: 'Угомонить ночного кота в 03:17',
    hintMode: 'gentle',
    category: 'animals',
    preferredBehaviors: ['time_slow', 'orbit', 'gravity_well'],
    preferredKeywords: [
      'мур',
      'сон',
      'короб',
      'лазер',
      'мята',
      'плед',
      'колбас',
      'корм',
      'радуг',
      'тепл',
      'тишин',
      'клуб',
      'рыб',
      'кофе',
    ],
    antiKeywords: ['тыгыдык', 'взрыв', 'шторм', 'гром', 'шок'],
  },
  // Guided #3 (index 2): Cheat-Scanner spotlight order
  {
    id: 'ord_03_cheat_scanner',
    caller: 'Штаб Чит-сканера',
    prompt: 'Что стоит у вас на столе? Взломай реальность: нажми «Чит-сканер», сфоткай предмет и сдай его!',
    shortPrompt: 'Что на столе? Взломай через Чит-сканер!',
    hintMode: 'any',
    category: 'scanner',
    isScannerOrder: true,
    preferredBehaviors: ['orbit', 'chain_spark', 'gravity_well'],
    preferredKeywords: [
      'кружк',
      'ноутбук',
      'ткань',
      'бумаг',
      'металл',
      'чашк',
      'клавиатур',
      'телефон',
      'книг',
      'ламп',
      'ручк',
      'очк',
      'ключ',
      'мыш',
      'бутыл',
      'кофе',
      'растен',
    ],
    antiKeywords: ['пустот', 'пыль'],
  },
  // Guided #4 (index 3): Mini-cosmos orbit/gravity_well spotlight order
  {
    id: 'ord_04_mini_orbit',
    caller: 'Диспетчер орбиты',
    prompt: 'Запусти мини-космос! Собери Планету (Земля+Земля в Вихре) или Торнадо (Воздух+Воздух в Вихре)',
    shortPrompt: 'Собери Планету (◎) или Торнадо (↻) в Вихре',
    hintMode: 'centrifuge',
    category: 'space',
    preferredBehaviors: ['orbit', 'gravity_well'],
    preferredKeywords: ['планет', 'лун', 'орбит', 'торнад', 'смерч', 'космос', 'звезд', 'солнц', 'водоворот', 'гора', 'дыра'],
    antiKeywords: ['грязь', 'пыль', 'болот'],
  },
  // Pool orders (index 4..19): diverse categories, max 1 office order
  {
    id: 'ord_04_fridge_chef',
    caller: 'Ночной дожор',
    prompt: 'В холодильнике только свет, горчица и засохший лимон. Свари мишлен-ужин!',
    shortPrompt: 'Ужин мишлен из горчицы и света',
    hintMode: 'gentle',
    category: 'kitchen',
    preferredBehaviors: ['gravity_well', 'orbit', 'neutral'],
    preferredKeywords: ['пицц', 'борщ', 'шашлык', 'суп', 'повар', 'хлеб', 'бутер', 'сыр', 'капуч', 'латте', 'соус'],
    antiKeywords: ['уголь', 'пепел', 'плесень', 'грязь'],
  },
  {
    id: 'ord_05_ikea_portal',
    caller: 'Сборщик шкафа',
    prompt: 'Собрал тумбочку по схеме, но осталось 7 лишних болтов и портал в Нарнию!',
    shortPrompt: '7 лишних болтов и портал в шкафу',
    hintMode: 'impact',
    category: 'kitchen',
    preferredBehaviors: ['gravity_well', 'orbit', 'unstable'],
    preferredKeywords: ['металл', 'магнит', 'скотч', 'изолент', 'молот', 'портал', 'сварк', 'ключ', 'камень'],
    antiKeywords: ['хаос', 'распад', 'пожар'],
  },
  {
    id: 'ord_06_burnt_pan',
    caller: 'Кулинар-пироман',
    prompt: 'Пытался пожарить яичницу, а получилась мини-лава на сковороде. Спаси кухню!',
    shortPrompt: 'Яичница превратилась в лаву на плите',
    hintMode: 'centrifuge',
    category: 'kitchen',
    preferredBehaviors: ['time_slow', 'repel', 'orbit'],
    preferredKeywords: ['лед', 'айсберг', 'дожд', 'туман', 'пожарн', 'пена', 'волн', 'ветер', 'пар', 'холод'],
    antiKeywords: ['лава', 'вулкан', 'взрыв', 'огонь'],
  },
  {
    id: 'ord_07_tea_camp',
    caller: 'Турист под дождём',
    prompt: 'Спички отсырели, ветер сдувает палатку, а хочется горячего чая и уюта!',
    shortPrompt: 'Согреть туриста и вскипятить чай',
    hintMode: 'gentle',
    category: 'kitchen',
    preferredBehaviors: ['chain_spark', 'time_slow', 'gravity_well'],
    preferredKeywords: ['костер', 'кипяток', 'пар', 'тепл', 'кружк', 'кофе', 'ткань', 'остров', 'солнц', 'лес'],
    antiKeywords: ['ураган', 'шторм', 'цунами', 'айсберг'],
  },
  {
    id: 'ord_08_goose_chase',
    caller: 'Деревенский бегун',
    prompt: 'За мной гонится разъярённый гусь, и он настроен на ближний бой! Прикрой!',
    shortPrompt: 'Спастись от разъярённого гуся',
    hintMode: 'impact',
    category: 'animals',
    preferredBehaviors: ['repel', 'orbit', 'chain_spark'],
    preferredKeywords: ['щит', 'ветер', 'хлеб', 'зерн', 'самол', 'герой', 'рыцар', 'лазер', 'пират', 'забор'],
    antiKeywords: ['кранч', 'драка'],
  },
  {
    id: 'ord_09_hedgehog_fog',
    caller: 'Ёжик в тумане',
    prompt: 'Потерял лошадку и узелок в густом молочном тумане — нужен яркий маяк!',
    shortPrompt: 'Провести ёжика сквозь густой туман',
    hintMode: 'gentle',
    category: 'animals',
    preferredBehaviors: ['chain_spark', 'orbit', 'gravity_well'],
    preferredKeywords: ['звезд', 'солнц', 'фонар', 'лазер', 'радуг', 'молн', 'костер', 'плазм', 'маяк', 'ветер'],
    antiKeywords: ['туман', 'дым', 'болот'],
  },
  {
    id: 'ord_10_pigeon_balcony',
    caller: 'Штаб голубятни',
    prompt: 'На балконе поселился наглый голубь в короне и требует дань семечками!',
    shortPrompt: 'Убедить наглого голубя улететь',
    hintMode: 'centrifuge',
    category: 'animals',
    preferredBehaviors: ['repel', 'orbit', 'unstable'],
    preferredKeywords: ['кот', 'робот', 'пылесос', 'ураган', 'ветер', 'зерк', 'дракон', 'блеск', 'хлопуш'],
    antiKeywords: ['хлеб', 'булка', 'сем'],
  },
  {
    id: 'ord_11_mars_rover',
    caller: 'Марсоход на мели',
    prompt: 'Застрял в красной пыли на Марсе, батарея на 2%, до рассвета далеко!',
    shortPrompt: 'Зарядить и вытащить марсоход',
    hintMode: 'centrifuge',
    category: 'space',
    preferredBehaviors: ['chain_spark', 'orbit', 'gravity_well'],
    preferredKeywords: ['электр', 'молн', 'солнц', 'плазм', 'лазер', 'робот', 'космос', 'магнит', 'космонавт', 'заряд'],
    antiKeywords: ['пыль', 'буря', 'песок', 'болот'],
  },
  {
    id: 'ord_12_black_hole_soup',
    caller: 'Астрофизик-повар',
    prompt: 'Чёрная дыра засасывает спутники и мою любимую кружку! Чем её заткнуть?',
    shortPrompt: 'Заткнуть голодную чёрную дыру',
    hintMode: 'impact',
    category: 'space',
    preferredBehaviors: ['unstable', 'repel', 'gravity_well'],
    preferredKeywords: ['сверхнов', 'звезд', 'пицц', 'борщ', 'алмаз', 'планет', 'метеор', 'космос', 'кот'],
    antiKeywords: ['дыра', 'вакуум', 'пустот'],
  },
  {
    id: 'ord_14_moon_base',
    caller: 'Лунный колонист',
    prompt: 'На Луне тихо, пыльно и нет воздуха! Создай уютную атмосферу на базе!',
    shortPrompt: 'Создать атмосферу на лунной базе',
    hintMode: 'gentle',
    category: 'space',
    preferredBehaviors: ['time_slow', 'orbit', 'gravity_well'],
    preferredKeywords: ['облак', 'лес', 'дожд', 'радуг', 'костер', 'кот', 'капуч', 'музык', 'океан', 'воздух'],
    antiKeywords: ['метеор', 'взрыв', 'пыль'],
  },
  {
    id: 'ord_15_dragon_tooth',
    caller: 'Сказочный дантист',
    prompt: 'У дракона разболелся клык — он чихает искрами и подпалил лес! Успокой его!',
    shortPrompt: 'Успокоить дракона с больным зубом',
    hintMode: 'gentle',
    category: 'magic',
    preferredBehaviors: ['time_slow', 'orbit', 'gravity_well'],
    preferredKeywords: ['айсберг', 'лед', 'мята', 'дожд', 'ветерин', 'алмаз', 'золот', 'снег', 'холод', 'сон'],
    antiKeywords: ['огонь', 'пожар', 'лава', 'взрыв'],
  },
  {
    id: 'ord_16_mirror_ghost',
    caller: 'Охотник за полтергейстом',
    prompt: 'В старом шкафу завёлся призрак, который ворует левые носки по одному!',
    shortPrompt: 'Поймать вора носков из зазеркалья',
    hintMode: 'impact',
    category: 'magic',
    preferredBehaviors: ['chain_spark', 'gravity_well', 'repel'],
    preferredKeywords: ['стекл', 'пылесос', 'молн', 'плазм', 'кот', 'лазер', 'магнит', 'огонь', 'свет', 'ткань'],
    antiKeywords: ['туман', 'дым', 'пыль'],
  },
  {
    id: 'ord_17_time_loop',
    caller: 'Хранитель песочных часов',
    prompt: 'Будильник снова прозвенел во вчерашний день! Разорви проклятую петлю времени!',
    shortPrompt: 'Разорвать временную петлю дня сурка',
    hintMode: 'centrifuge',
    category: 'magic',
    preferredBehaviors: ['unstable', 'chain_spark', 'time_slow'],
    preferredKeywords: ['песок', 'стекл', 'сверхнов', 'взрыв', 'молн', 'феникс', 'звезд', 'комета', 'плазм'],
    antiKeywords: ['сон', 'прокраст', 'болот'],
  },
  {
    id: 'ord_18_wizard_exam',
    caller: 'Магистр алхимии',
    prompt: 'Экзаменатор ждёт чудо за 10 секунд без волшебной палочки — удиви старика!',
    shortPrompt: 'Удивить старого мага без палочки',
    hintMode: 'centrifuge',
    category: 'magic',
    preferredBehaviors: ['orbit', 'chain_spark', 'gravity_well'],
    preferredKeywords: ['феникс', 'дракон', 'радуг', 'золот', 'алмаз', 'прометей', 'звезд', 'русалк', 'артефакт'],
    antiKeywords: ['грязь', 'пепел', 'пыль'],
  },
  {
    id: 'ord_19_volcano_raft',
    caller: 'Экстремал на плоту',
    prompt: 'Снизу кипит вулкан, а сверху бьёт гроза — нужен дерзкий путь к спасению!',
    shortPrompt: 'Выбраться между вулканом и грозой',
    hintMode: 'impact',
    category: 'extreme',
    preferredBehaviors: ['repel', 'orbit', 'unstable'],
    preferredKeywords: ['самол', 'ракета', 'ураган', 'остров', 'герой', 'пират', 'дракон', 'феникс', 'волн'],
    antiKeywords: ['лава', 'вулкан', 'гроза'],
  },
  // Single office/hackathon order (1 out of 20 = 5%, well below <= 2 cap)
  {
    id: 'ord_20_hackathon_demo',
    caller: 'Жюри хакатона',
    prompt: 'До конца защиты осталась минута! Брось в колбу элемент, от которого скажут «Вау!»',
    shortPrompt: 'Покорить жюри хакатона за 60 секунд',
    hintMode: 'centrifuge',
    category: 'office',
    preferredBehaviors: ['gravity_well', 'chain_spark', 'orbit'],
    preferredKeywords: ['квантов', 'плазм', 'сверхнов', 'дракон', 'космос', 'алмаз', 'золот', 'кот', 'робот', 'феникс'],
    antiKeywords: ['баг', 'краш', 'выгоран', 'кранч'],
  },
]

const ORDER_BY_ID: ReadonlyMap<string, OrderDef> = new Map(
  QUANTUM_ORDERS.map((order) => [order.id, order]),
)

export const PENALTY_SCENARIOS: Readonly<Record<PenaltyScenarioId, PenaltyScenarioDef>> = {
  idiot_sandwich: {
    id: 'idiot_sandwich',
    title: 'Сложи, кто ты!',
    promptHint: 'Соедини Хлеб + Эго',
    elementA: {
      id: 'penalty_bread',
      name: 'Хлеб',
      code: 'Br',
      shape: 'hex',
      color_primary: '#E0A96D',
      color_secondary: '#FEF3C7',
      behavior: 'neutral',
      mass: 1.0,
      gravity_scale: 0.5,
      radius: 24,
      flavor: 'Мягкий ломоть для поучительных бутербродов.',
    },
    elementB: {
      id: 'penalty_ego',
      name: 'Эго',
      code: 'Eg',
      shape: 'orb',
      color_primary: '#C084FC',
      color_secondary: '#F3E8FF',
      behavior: 'neutral',
      mass: 1.4,
      gravity_scale: -0.2,
      radius: 26,
      flavor: 'Раздутое до размеров колбы самомнение.',
    },
    result: {
      id: 'penalty_idiot_sandwich',
      name: 'Бутерброд-Огузок',
      code: 'Og',
      shape: 'core',
      color_primary: '#F59E0B',
      color_secondary: '#FEF3C7',
      behavior: 'neutral',
      mass: 1.8,
      gravity_scale: 0.7,
      radius: 28,
      flavor: '— Что ты такое? — Я огузок с хлебом, шеф!',
    },
    roast: '— Что ты такое? — Я огузок с хлебом, шеф! Теперь свари что-нибудь настоящее.',
  },
  flask_duty_clown: {
    id: 'flask_duty_clown',
    title: 'Сложи, кто ты!',
    promptHint: 'Соедини Клоун + Колпак',
    elementA: {
      id: 'penalty_clown',
      name: 'Клоун',
      code: 'Cl',
      shape: 'star',
      color_primary: '#F87171',
      color_secondary: '#FEE2E2',
      behavior: 'neutral',
      mass: 1.1,
      gravity_scale: 0.3,
      radius: 24,
      flavor: 'Цирковой ветеран с опытом сдачи стартеров.',
    },
    elementB: {
      id: 'penalty_jester_hat',
      name: 'Колпак',
      code: 'Jh',
      shape: 'crystal',
      color_primary: '#60A5FA',
      color_secondary: '#DBEAFE',
      behavior: 'neutral',
      mass: 0.8,
      gravity_scale: 0.2,
      radius: 23,
      flavor: 'Звенит бубенцами при каждой глупости.',
    },
    result: {
      id: 'penalty_flask_duty_clown',
      name: 'Дежурный по колбе',
      code: 'Dc',
      shape: 'ring',
      color_primary: '#FB7185',
      color_secondary: '#FFE4E6',
      behavior: 'neutral',
      mass: 1.6,
      gravity_scale: 0.5,
      radius: 28,
      flavor: 'Главный по сырым стартерам без права на обед.',
    },
    roast: 'Поздравляю, Дежурный по колбе! Колпак тебе к лицу — теперь покажи алхимию.',
  },
}

const DEFAULT_STARTER_IDS: ReadonlyArray<string> = ['water', 'fire', 'earth', 'air']

const PERFORMANCE_EFFECTS: Record<PerformanceEffectId, PerformanceEffectDef> = {
  turbo_panic: {
    id: 'turbo_panic',
    label: '⚡ ТУРБО-ПАНИКА!',
    durationMs: 3500,
    accentColor: '#F59E0B',
  },
  antigrav_burst: {
    id: 'antigrav_burst',
    label: '🎈 АНТИГРАВ-ВСПЫШКА!',
    durationMs: 3200,
    accentColor: '#38BDF8',
  },
  shockwave: {
    id: 'shockwave',
    label: '💥 УДАРНАЯ ВОЛНА!',
    durationMs: 1600,
    accentColor: '#EF4444',
  },
  slowmo_zen: {
    id: 'slowmo_zen',
    label: '🧘 ДЗЕН-ЗАМЕДЛЕНИЕ...',
    durationMs: 3200,
    accentColor: '#818CF8',
  },
}

export const STARTER_ROASTS: readonly string[] = [
  'Сырой «{name}» из упаковки?! Смешай хотя бы два шара, алхимик!',
  'Принести голый «{name}» — как подать сырую муку вместо торта.',
  '«{name}» прямо из стартового дока? Колба покраснела от стыда!',
  'Судья швырнул «{name}» обратно: тут реактор, а не склад сырья!',
  'Серьёзно — базовый «{name}»? Попробуй хотя бы стукнуть его об соседа.',
  '«{name}» без синтеза не считается: даже тостер делает сложнее.',
  'Ого, первозданный «{name}»! И ноль усилий на варку. Минус терпение!',
  'Эй, шеф просил блюдо алхимии, а не полуфабрикат «{name}»!',
  'Реактор зевнул от «{name}» — скрести пару стихий перед сдачей!',
]

export const DUPLICATE_ROASTS: readonly string[] = [
  'Опять «{name}»?! Ты только что совал его в шлюз — пластинку заело?',
  'Дежавю: второй раз «{name}» за один заказ не пролезет!',
  '«{name}» уже получал от ворот поворот. Свари что-нибудь новенькое!',
  'Клон-атака из «{name}» провалилась: Судья помнит всё!',
  'Нет, «{name}» не станет гениальнее со второй попытки подряд.',
  'Хватит спамить «{name}» — в колбе десятки других реакций!',
  'Судья поставил штамп «ДУБЛЬ» прямо на «{name}». Меняй рецепт!',
  'Повторный «{name}» звучит как плохая шутка, рассказанная дважды.',
  'Не пытайся пропихнуть «{name}» снова — терпение реактора не резиновое!',
]

export const FAIL_VERDICTS: readonly string[] = [
  '«{name}» только усугубил бардак. Заказчик заблокировал твой канал.',
  'Грандиозный провал: «{name}» сотворил ровно то, от чего спасались!',
  'Судья вытер слёзы смеха: «{name}» — худший эксперимент недели.',
  'Ну хоть бабахнуло ярко. Но за «{name}» — жирная двойка по физике.',
  '«{name}» вызвал недоумение даже у квантовых тараканов. Мимо кассы!',
  'Заказчик поглядел на «{name}» и молча ушёл пешком на другую планету.',
  'Амбициозно, дерзко и совершенно мимо цели: «{name}» не сработал.',
  'Экспертная комиссия просит забрать «{name}» назад и сделать вид, что не было.',
  'Если цель была всех запутать, «{name}» победил. Но заказ всё ещё горит!',
]

export const MEH_VERDICTS: readonly string[] = [
  '«{name}» — на троечку. Держится на честном слове и синей изоленте.',
  'Заказчик покрутил «{name}», вздохнул и буркнул: «Ладно, сойдёт...»',
  'Спорный ход с «{name}», зато не скучно. Могло рвануть и хуже!',
  'Судья долго прищуривался на «{name}», но логику в тумане разглядел.',
  'Не шедевр, но «{name}» кое-как заткнул дыру в задаче. Зачёт авансом!',
  '«{name}» выглядит странновато, однако заказчик перестал кричать — уже победа.',
  'В инструкции такого не было, но «{name}» на удивление почти помог.',
  'Скромно, шероховато, зато душевно: «{name}» получает крепкую серединку.',
  '«{name}» работает на половинку ставки: не идеально, но жить можно.',
]

export const CHAOS_VERDICTS: readonly string[] = [
  'Дикий ход! «{name}» решил задачу самым абсурдным путём во Вселенной!',
  'Хаос-класс! «{name}» сработал так нелепо, что заказчик захлопал стоя.',
  'Вопреки всем учебникам: «{name}» перевернул сцену и вырвал победу!',
  'Безумие 80-го уровня: «{name}» погнул законы гравитации, но спас ситуацию!',
  'Никто не понимает как, но «{name}» разрулил кризис за три секунды!',
  'Чистая импровизация! «{name}» устроил фейерверк и попал точно в яблочко.',
  'Квантовый абсурд в лучшем виде: «{name}» сломал шаблон и выиграл раунд!',
  'Судья смеётся в голос: «{name}» — безумие, которое реально работает!',
  'Опасно, громко, непредсказуемо — именно за такой «{name}» любят науку!',
]

export const GENIUS_VERDICTS: readonly string[] = [
  'ГЕНИАЛЬНО! «{name}» — стопроцентное попадание, Нобелевка уже в пути!',
  '10 из 10! «{name}» закрыл заказ так филигранно, что Судья прослезился.',
  'Абсолютный триумф! С таким «{name}» хоть сейчас на главную сцену!',
  'Заказчик в полном восторге: «{name}» — ровно то чудо, о котором мечтали!',
  'Ювелирная алхимия! «{name}» щёлкнул задачу, как орешек.',
  'Браво! «{name}» — эталон вкуса, физики и дерзкой инженерной мысли!',
  'Судья встал и аплодирует: «{name}» превзошёл все мыслимые ГОСТы!',
  'Космическая точность: «{name}» сработал чище швейцарского реактора!',
  'Легендарно! «{name}» войдёт в золотой фонд квантовых решений!',
]

function normalizeSimple(raw: string): string {
  return raw.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
}

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function clampInt(value: number, min: number, max: number): number {
  const rounded = Math.round(value)
  if (rounded < min) return min
  if (rounded > max) return max
  return rounded
}

function fillTemplate(template: string, elementName: string): string {
  return template.replace(/\{name\}/g, elementName)
}

function computeResonanceBonus(score: number): number {
  return Math.max(6, Math.min(30, Math.round(8 + (score / 100) * 20)))
}

function tagFromScore(score: number): JudgeReactionTag {
  if (score >= 82) return 'genius'
  if (score >= 62) return 'chaos'
  if (score >= 39) return 'meh'
  return 'fail'
}

function shuffleOrders(items: ReadonlyArray<OrderDef>, seedState: number): OrderDef[] {
  const arr = items.slice()
  let state = seedState >>> 0
  for (let i = arr.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const j = state % (i + 1)
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

function buildRawCycleOrders(cycleIndex: number, seedNum: number): OrderDef[] {
  if (cycleIndex === 0) {
    return shuffleOrders(QUANTUM_ORDERS.slice(4), (seedNum ^ 0x9e3779b9) >>> 0)
  }
  const mix = (seedNum + Math.imul(cycleIndex, 2654435761)) >>> 0
  return shuffleOrders(QUANTUM_ORDERS, mix)
}

function buildCycleOrders(cycleIndex: number, seedNum: number): OrderDef[] {
  const arr = buildRawCycleOrders(cycleIndex, seedNum)
  if (cycleIndex >= 1 && arr.length > 1) {
    const prevRaw = buildRawCycleOrders(cycleIndex - 1, seedNum)
    const prevLastId = prevRaw.length > 0 ? prevRaw[prevRaw.length - 1].id : null
    if (prevLastId && arr[0].id === prevLastId) {
      const tmp = arr[0]
      arr[0] = arr[1]
      arr[1] = tmp
    }
  }
  return arr
}

/**
 * Look up a Quantum Order by its stable ID, returning null if unknown.
 */
export function getOrderById(orderId: string): OrderDef | null {
  if (typeof orderId !== 'string' || orderId.length === 0) {
    return null
  }
  return ORDER_BY_ID.get(orderId) ?? null
}

/**
 * Deterministically pick the next Quantum Order:
 * - Indices 0..3 return the guided onboarding orders (Order #3 is ord_03_cheat_scanner, Order #4 is ord_04_mini_orbit).
 * - Indices >= 4 use a deterministic non-repeating rotation that never repeats recentOrderIds
 *   or the immediately preceding order back-to-back.
 */
export function pickNextOrder(
  orderIndex: number,
  recentOrderIds: ReadonlyArray<string>,
  seed: number = 0,
): OrderDef {
  const len = QUANTUM_ORDERS.length
  let safeIndex = 0
  if (typeof orderIndex === 'number' && Number.isFinite(orderIndex)) {
    const floored = Math.floor(orderIndex)
    safeIndex = floored < 0 ? ((floored % len) + len) % len : floored
  }

  const seedNum = typeof seed === 'number' && Number.isFinite(seed) ? Math.floor(seed) : 0

  const cleanRecent: string[] = []
  if (Array.isArray(recentOrderIds)) {
    for (let i = 0; i < recentOrderIds.length; i += 1) {
      const id = recentOrderIds[i]
      if (typeof id === 'string' && id.length > 0) {
        cleanRecent.push(id)
      }
    }
  }
  const lastOrderId = cleanRecent.length > 0 ? cleanRecent[cleanRecent.length - 1] : null

  if (safeIndex < 4) {
    const guided = QUANTUM_ORDERS[safeIndex]
    if (guided.id !== lastOrderId) {
      return guided
    }
  }

  const firstCycleSize = Math.max(1, len - 4)
  let cycleIndex = 0
  let pos = 0
  if (safeIndex < 4) {
    cycleIndex = 0
    pos = safeIndex % firstCycleSize
  } else if (safeIndex < 4 + firstCycleSize) {
    cycleIndex = 0
    pos = safeIndex - 4
  } else {
    const postFirst = safeIndex - 4 - firstCycleSize
    cycleIndex = 1 + Math.floor(postFirst / len)
    pos = postFirst % len
  }

  const cycle = buildCycleOrders(cycleIndex, seedNum)
  const rotated: OrderDef[] = []
  const seenInRotated = new Set<string>()
  for (let i = 0; i < cycle.length; i += 1) {
    const item = cycle[(pos + i) % cycle.length]
    if (!seenInRotated.has(item.id)) {
      seenInRotated.add(item.id)
      rotated.push(item)
    }
  }
  for (let i = 0; i < QUANTUM_ORDERS.length; i += 1) {
    const item = QUANTUM_ORDERS[i]
    if (!seenInRotated.has(item.id)) {
      seenInRotated.add(item.id)
      rotated.push(item)
    }
  }

  // Try excluding all recent IDs first; progressively relax oldest entries if needed,
  // while strictly forbidding an immediate back-to-back repeat of lastOrderId.
  for (let drop = 0; drop <= cleanRecent.length; drop += 1) {
    const activeExclude = new Set<string>(cleanRecent.slice(drop))
    if (lastOrderId !== null && rotated.length > 1) {
      activeExclude.add(lastOrderId)
    }
    for (let i = 0; i < rotated.length; i += 1) {
      if (!activeExclude.has(rotated[i].id)) {
        return rotated[i]
      }
    }
  }

  return rotated[0]
}

/**
 * Retrieve the active Quantum Order by index:
 * indices 0..3 return guided onboarding orders; >= 4 use deterministic non-repeating rotation.
 */
export function getCurrentOrder(orderIndex: number): OrderDef {
  return pickNextOrder(orderIndex, [], 0)
}

/**
 * Return a spoiler-free contextual hint for an order when the player taps the top order card.
 */
export function getOrderSoftHint(order: OrderDef): string {
  if (order.isScannerOrder) {
    return 'Нажми жёлтую кнопку 📷 ЧИТ-СКАН внизу, сфоткай предмет и перетащи шар в левый слот ✓.'
  }
  const modeHint =
    order.hintMode === 'gentle'
      ? 'мягкое удержание'
      : order.hintMode === 'impact'
        ? 'резкий бросок'
        : order.hintMode === 'centrifuge'
          ? 'Вихрь'
          : 'любой синтез'
  return `${order.prompt} (Намёк: подойдёт креативный крафт — попробуй ${modeHint}, затем перетащи шар в левый слот ✓)`
}

/**
 * Look up a "Сложи, кто ты" penalty scenario definition by ID.
 */
export function getPenaltyScenarioById(
  id: PenaltyScenarioId | null | undefined,
): PenaltyScenarioDef | null {
  if (id === 'idiot_sandwich' || id === 'flask_duty_clown') {
    return PENALTY_SCENARIOS[id]
  }
  return null
}

/**
 * Resolve offline synthesis inside a penalty mini-scene (order-independent).
 * Returns the comedic penalty result ElementDef when the two penalty components match, else null.
 */
export function resolvePenaltySynthesis(
  scenarioId: PenaltyScenarioId,
  aId: string,
  bId: string,
): ElementDef | null {
  const scenario = getPenaltyScenarioById(scenarioId)
  if (!scenario) {
    return null
  }
  const direct = aId === scenario.elementA.id && bId === scenario.elementB.id
  const swapped = aId === scenario.elementB.id && bId === scenario.elementA.id
  if (!direct && !swapped) {
    return null
  }
  return { ...scenario.result }
}

function pickNonRepeatingVerdict(
  pool: readonly string[],
  elementName: string,
  seedHash: number,
  recentVerdicts?: ReadonlyArray<string>,
): string {
  const recentNorm = new Set<string>()
  if (Array.isArray(recentVerdicts)) {
    for (let i = 0; i < recentVerdicts.length; i += 1) {
      const v = recentVerdicts[i]
      if (typeof v === 'string' && v.trim().length > 0) {
        recentNorm.add(normalizeSimple(v))
      }
    }
  }
  const startIdx = seedHash % pool.length
  for (let offset = 0; offset < pool.length; offset += 1) {
    const candidate = fillTemplate(pool[(startIdx + offset) % pool.length], elementName)
    if (!recentNorm.has(normalizeSimple(candidate))) {
      return candidate
    }
  }
  return fillTemplate(pool[startIdx], elementName)
}

/**
 * Deterministic, sarcastic offline Judge used when backend is unreachable or disabled.
 * Roasts raw starters (18-38%) and duplicates (16-34%), rewards keyword & behavior matches,
 * avoids recent_verdicts, and clamps score to 12..100.
 */
export function evaluateOrderOffline(
  order: OrderDef,
  element: ElementDef,
  starterIds?: ReadonlyArray<string>,
  context?: JudgeAttemptContext,
): JudgeApiResponse {
  const starters = starterIds && starterIds.length > 0 ? starterIds : DEFAULT_STARTER_IDS
  const hash = fnv1a32(`${order.id}|${element.id}|${element.name}|${element.behavior}|${element.flavor}`)
  const verdictSeedHash = context
    ? fnv1a32(
        `${order.id}|${element.id}|${context.attempt_number ?? 1}|${context.mood_seed ?? 0}`,
        hash,
      )
    : hash

  const haystack = normalizeSimple(`${element.name} ${element.flavor} ${element.id}`)

  let antiHits = 0
  if (Array.isArray(order.antiKeywords)) {
    for (let i = 0; i < order.antiKeywords.length; i++) {
      const kw = normalizeSimple(order.antiKeywords[i])
      if (kw.length > 0 && haystack.indexOf(kw) !== -1) {
        antiHits += 1
      }
    }
  }

  const isRawStarter = context?.is_raw_starter === true || starters.indexOf(element.id) !== -1
  if (isRawStarter) {
    const score = antiHits > 0 ? 18 + (hash % 7) : 22 + (hash % 17)
    const verdict = pickNonRepeatingVerdict(
      STARTER_ROASTS,
      element.name,
      verdictSeedHash,
      context?.recent_verdicts,
    )
    return {
      score,
      verdict,
      reaction_tag: 'fail',
      resonance_bonus: computeResonanceBonus(score),
      source: 'local_offline',
    }
  }

  if (context?.is_duplicate === true) {
    const score = 16 + (hash % 19)
    const verdict = pickNonRepeatingVerdict(
      DUPLICATE_ROASTS,
      element.name,
      verdictSeedHash,
      context?.recent_verdicts,
    )
    return {
      score,
      verdict,
      reaction_tag: 'fail',
      resonance_bonus: computeResonanceBonus(score),
      source: 'local_offline',
    }
  }

  let keywordHits = 0
  for (let i = 0; i < order.preferredKeywords.length; i++) {
    const kw = normalizeSimple(order.preferredKeywords[i])
    if (kw.length > 0 && haystack.indexOf(kw) !== -1) {
      keywordHits += 1
    }
  }

  const behaviorMatch = order.preferredBehaviors.indexOf(element.behavior) !== -1

  // Base score 48..69 so creative crafted elements sit in meh/chaos rather than harsh fail.
  let rawScore = 48 + (hash % 22)
  if (behaviorMatch) {
    rawScore += 18
  }
  if (keywordHits > 0) {
    rawScore += Math.min(32, 16 + (keywordHits - 1) * 10)
  }
  if (element.behavior !== 'neutral' && !behaviorMatch) {
    rawScore += 6
  }
  if (antiHits > 0) {
    rawScore -= Math.min(38, 24 + (antiHits - 1) * 10)
  }

  const score = clampInt(rawScore, 12, 100)
  const tag = tagFromScore(score)

  let pool: readonly string[]
  switch (tag) {
    case 'genius':
      pool = GENIUS_VERDICTS
      break
    case 'chaos':
      pool = CHAOS_VERDICTS
      break
    case 'meh':
      pool = MEH_VERDICTS
      break
    case 'fail':
      pool = FAIL_VERDICTS
      break
  }

  const verdict = pickNonRepeatingVerdict(
    pool,
    element.name,
    verdictSeedHash,
    context?.recent_verdicts,
  )
  return {
    score,
    verdict,
    reaction_tag: tag,
    resonance_bonus: computeResonanceBonus(score),
    source: 'local_offline',
  }
}

function isValidJudgeResponse(raw: unknown): raw is JudgeApiResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return false
  }
  const obj = raw as Record<string, unknown>
  if (typeof obj.score !== 'number' || !Number.isFinite(obj.score)) {
    return false
  }
  if (typeof obj.verdict !== 'string' || obj.verdict.trim().length === 0) {
    return false
  }
  if (
    obj.reaction_tag !== 'genius' &&
    obj.reaction_tag !== 'chaos' &&
    obj.reaction_tag !== 'fail' &&
    obj.reaction_tag !== 'meh'
  ) {
    return false
  }
  return true
}

/**
 * Ask the remote LLM Judge for a verdict (passing optional attempt/mood/history context),
 * seamlessly falling back to evaluateOrderOffline when transport is absent, errors out,
 * times out, or returns malformed data.
 */
export async function judgeOrderWithFallback(
  order: OrderDef,
  element: ElementDef,
  transport?: ReactionTransport | null,
  starterIds?: ReadonlyArray<string>,
  context?: JudgeAttemptContext,
): Promise<JudgeApiResponse> {
  if (transport && typeof transport.judgeOrder === 'function') {
    try {
      const request: JudgeApiRequest = {
        order_id: order.id,
        order_text: order.prompt,
        element,
        lang: 'ru',
      }
      if (context) {
        if (typeof context.attempt_number === 'number' && Number.isFinite(context.attempt_number)) {
          request.attempt_number = clampInt(context.attempt_number, 1, 20)
        }
        if (Array.isArray(context.recent_verdicts) && context.recent_verdicts.length > 0) {
          const cleanVerdicts: string[] = []
          for (let i = 0; i < context.recent_verdicts.length; i += 1) {
            const v = context.recent_verdicts[i]
            if (typeof v === 'string' && v.trim().length > 0) {
              cleanVerdicts.push(v.trim())
            }
          }
          if (cleanVerdicts.length > 0) {
            request.recent_verdicts = cleanVerdicts.slice(-JUDGE_PATIENCE.MAX_RECENT_VERDICTS)
          }
        }
        if (typeof context.is_raw_starter === 'boolean') {
          request.is_raw_starter = context.is_raw_starter
        }
        if (typeof context.is_duplicate === 'boolean') {
          request.is_duplicate = context.is_duplicate
        }
        if (typeof context.mood_seed === 'number' && Number.isFinite(context.mood_seed)) {
          request.mood_seed = Math.round(context.mood_seed)
        }
      }

      const remote = await transport.judgeOrder(request)
      if (isValidJudgeResponse(remote)) {
        const clampedScore = clampInt(remote.score, 0, 100)
        const bonus =
          typeof remote.resonance_bonus === 'number' && Number.isFinite(remote.resonance_bonus)
            ? clampInt(remote.resonance_bonus, 6, 30)
            : computeResonanceBonus(clampedScore)
        const source =
          remote.source === 'llm' || remote.source === 'server_fallback'
            ? remote.source
            : 'llm'
        return {
          score: clampedScore,
          verdict: remote.verdict.trim(),
          reaction_tag: remote.reaction_tag,
          resonance_bonus: bonus,
          source,
        }
      }
    } catch {
      // Seamless fallback to local offline judge.
    }
  }

  return evaluateOrderOffline(order, element, starterIds, context)
}

function hasAnyKeyword(haystack: string, keywords: readonly string[]): boolean {
  for (let i = 0; i < keywords.length; i++) {
    if (haystack.indexOf(keywords[i]) !== -1) {
      return true
    }
  }
  return false
}

/**
 * Pick an optional physical chamber mini-performance for exciting, active, or chaotic syntheses.
 * Returns null for calm neutral elements so performances feel special and punchy.
 */
export function pickPerformanceEffect(
  element: ElementDef,
  condition: Condition,
  isNewElement: boolean,
): PerformanceEffectDef | null {
  if (element.behavior === 'unstable') {
    return PERFORMANCE_EFFECTS.shockwave
  }
  if (element.behavior === 'chain_spark') {
    return PERFORMANCE_EFFECTS.turbo_panic
  }
  if (element.behavior === 'time_slow') {
    return PERFORMANCE_EFFECTS.slowmo_zen
  }
  if (element.behavior === 'repel' || element.gravity_scale <= -0.25) {
    return PERFORMANCE_EFFECTS.antigrav_burst
  }

  const haystack = normalizeSimple(`${element.name} ${element.flavor} ${element.id}`)
  if (hasAnyKeyword(haystack, ['паник', 'тыгыдык', 'кофе', 'турбо', 'эспрессо', 'энерг', 'бешен'])) {
    return PERFORMANCE_EFFECTS.turbo_panic
  }
  if (hasAnyKeyword(haystack, ['взрыв', 'бум', 'бабах', 'шок', 'детонац', 'катастроф'])) {
    return PERFORMANCE_EFFECTS.shockwave
  }
  if (hasAnyKeyword(haystack, ['дзен', 'сон', 'медитац', 'мур', 'тишин', 'отпуск'])) {
    return PERFORMANCE_EFFECTS.slowmo_zen
  }
  if (hasAnyKeyword(haystack, ['антиграв', 'невесом', 'левит', 'полет', 'космос'])) {
    return PERFORMANCE_EFFECTS.antigrav_burst
  }

  if (isNewElement && condition === 'impact' && element.mass >= 2.2) {
    return PERFORMANCE_EFFECTS.shockwave
  }

  return null
}
