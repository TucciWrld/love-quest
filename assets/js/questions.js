/* LOVE QUEST — question bank
 * Owner: Doer. Plain script, no modules, no DOM, no storage.
 * Load order: first (before matching.js).
 */
(function () {
  'use strict';

  window.LQ = window.LQ || {};
  var LQ = window.LQ;

  /* ------------------------------------------------------------------ */
  /* Categories                                                          */
  /* ------------------------------------------------------------------ */

  LQ.CATEGORIES = [
    { key: 'romantic', label: 'Romantic', emoji: '❤️', blurb: 'How you love' },
    { key: 'personality', label: 'Personality', emoji: '🧩', blurb: 'How you tick' },
    { key: 'future', label: 'Future', emoji: '🌅', blurb: 'Where you are going' },
    { key: 'funny', label: 'Funny', emoji: '😂', blurb: 'How you laugh' },
    { key: 'deep', label: 'Deep', emoji: '🌊', blurb: 'What you carry' }
  ];

  var CATEGORY_BY_KEY = {};
  LQ.CATEGORIES.forEach(function (c) { CATEGORY_BY_KEY[c.key] = c; });
  LQ.CATEGORY_KEYS = LQ.CATEGORIES.map(function (c) { return c.key; });

  LQ.getCategory = function (key) {
    return CATEGORY_BY_KEY[key] || null;
  };

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */

  var BINARY_ROWS = {
    tf: [['true', 'True'], ['false', 'False']],
    yesno: [['yes', 'Yes'], ['no', 'No']]
  };

  function binaryOptions(type) {
    var rows = BINARY_ROWS[type];
    if (!rows) return [];
    return rows.map(function (row) { return { v: row[0], label: row[1] }; });
  }

  /**
   * Uniform binary option list.
   *  - withBinaryOptions('tf')  -> [{v:'true',label:'True'},{v:'false',label:'False'}]
   *  - withBinaryOptions('yesno') -> [{v:'yes'...},{v:'no'...}]
   *  - withBinaryOptions(question) -> a copy of the question with options filled
   * Fresh arrays each call, so callers may mutate safely.
   */
  function withBinaryOptions(input) {
    if (input && typeof input === 'object') {
      var key = input.type;
      if (key !== 'tf' && key !== 'yesno') return input;
      var copy = {};
      for (var prop in input) {
        if (Object.prototype.hasOwnProperty.call(input, prop)) copy[prop] = input[prop];
      }
      copy.options = binaryOptions(key);
      return copy;
    }
    if (input === 'tf' || input === 'yesno') return binaryOptions(input);
    throw new TypeError('withBinaryOptions expects "tf", "yesno" or a question object');
  }

  LQ.withBinaryOptions = withBinaryOptions;

  function rows(list) {
    return (list || []).map(function (row) {
      return { v: String(row[0]), label: String(row[1]), sim: (row[2] || []).slice() };
    });
  }

  function clampWeight(w) {
    var n = Math.round(Number(w));
    if (!isFinite(n) || n < 1) return 1;
    if (n > 3) return 3;
    return n;
  }

  /** Builders bound to one category, so every question keeps its category. */
  function factory(category) {
    function base(id, type, text, options, extra) {
      extra = extra || {};
      return {
        id: String(id),
        category: category,
        type: type,
        text: String(text),
        hint: extra.hint ? String(extra.hint) : '',
        options: options,
        subjective: extra.subjective !== undefined
          ? !!extra.subjective
          : (type === 'text' || extra.deep === true),
        weight: clampWeight(extra.weight),
        tags: extra.tags ? extra.tags.slice() : []
      };
    }
    return {
      mc: function (id, text, list, extra) { return base(id, 'mc', text, rows(list), extra); },
      emoji: function (id, text, list, extra) { return base(id, 'emoji', text, rows(list), extra); },
      tf: function (id, text, extra) { return base(id, 'tf', text, withBinaryOptions('tf'), extra); },
      yn: function (id, text, extra) { return base(id, 'yesno', text, withBinaryOptions('yesno'), extra); },
      txt: function (id, text, extra) { return base(id, 'text', text, [], extra); }
    };
  }

  /* ------------------------------------------------------------------ */
  /* Question bank — 25 per category (125), ids stable                   */
  /* "brief-example" tags: the 10 signature questions from the brief.     */
  /* ------------------------------------------------------------------ */

  var R = factory('romantic');
  var P = factory('personality');
  var F = factory('future');
  var U = factory('funny');
  var D = factory('deep');

  var ROMANTIC = [
    R.txt('rom_first_impression', 'What was your first impression of me?',
      { weight: 2, tags: ['brief-example', 'first-date'] }),
    R.mc('rom_love_language', 'How do you most feel loved?', [
      ['words', 'Words of affirmation'],
      ['time', 'Quality time'],
      ['touch', 'Physical touch'],
      ['gifts', 'Thoughtful gifts'],
      ['acts', 'Acts of service']
    ], { weight: 3, tags: ['brief-example', 'first-date'] }),
    R.mc('rom_ideal_date', "What's your ideal date night?", [
      ['cozy', 'Cozy night in'],
      ['dinner', 'Dinner somewhere nice'],
      ['adventure', 'Outdoors adventure'],
      ['music', 'Live music']
    ], { tags: ['first-date'] }),
    R.yn('rom_pda', 'Are you comfortable holding hands in public?'),
    R.tf('rom_morning', "I'm at my best before 9am."),
    R.mc('rom_text_rhythm', 'How much texting during the day feels right?', [
      ['allday', 'All day, little updates'],
      ['few', 'A few times'],
      ['night', 'Mostly in the evening'],
      ['needed', 'Only when there is news']
    ]),
    R.emoji('rom_love_emoji', 'Which emoji sums up how love feels to you?', [
      ['❤️', 'Love', ['🥰']],
      ['🥰', 'Warm', ['❤️']],
      ['🔥', 'Passion'],
      ['😂', 'Best friends first']
    ]),
    R.mc('rom_anniversary', 'Anniversaries matter because…', [
      ['history', 'They honour our history'],
      ['excuse', 'Any excuse to celebrate'],
      ['stress', 'They stress me out'],
      ['forget', 'I honestly forget dates']
    ]),
    R.txt('rom_surprise', 'Describe a small surprise that would make your week.',
      { tags: ['brief-example'] }),
    R.yn('rom_space', "Do you need real alone time even when you're in love?"),
    R.mc('rom_jealousy', 'When jealousy shows up, you usually…', [
      ['talk', 'Talk it out straight away'],
      ['quiet', 'Go quiet for a bit'],
      ['joke', 'Joke about it'],
      ['reassure', 'Ask for reassurance']
    ]),
    R.mc('rom_apology', 'What makes an apology feel real?', [
      ['words', 'The right words'],
      ['change', 'Changed behaviour'],
      ['hug', 'A hug'],
      ['time', 'Time and space']
    ]),
    R.tf('rom_cuddle', 'Cuddling is my favourite way to end a day.'),
    R.txt('rom_hard_day', "Write the three words you'd most want to hear after a hard day."),
    R.yn('rom_long_distance', 'Could you do a year of long distance to keep the person?'),
    R.emoji('rom_song_emoji', 'Pick the emoji for our song.', [
      ['🎵', 'Soft and sweet'],
      ['🎸', 'Loud and live'],
      ['🎹', 'Slow and sad'],
      ['🥁', 'Chaotic fun']
    ]),
    R.mc('rom_first_move', 'Who usually makes the first move?', [
      ['me', 'Me'],
      ['you', 'You'],
      ['brave', 'Whoever feels brave'],
      ['mutual', "It's always mutual"]
    ]),
    R.txt('rom_compliment', 'Which compliment from me do you remember best?',
      { weight: 2 }),
    R.mc('rom_trip', 'Your perfect romantic trip is…', [
      ['beach', 'A quiet beach'],
      ['city', 'A big city'],
      ['mountains', 'Mountains and a cabin'],
      ['road', 'A long road trip']
    ]),
    R.tf('rom_kitchen_dance', "I'd rather slow dance in the kitchen than at a wedding."),
    R.mc('rom_kiss', 'A perfect kiss happens…', [
      ['hello', 'At hello or goodbye'],
      ['rain', 'In the rain'],
      ['laugh', 'Mid-laugh'],
      ['kitchen', 'In the kitchen']
    ]),
    R.txt('rom_small_thing', 'What tiny thing I do makes you feel loved?',
      { weight: 2 }),
    R.yn('rom_share_phone', 'Is sharing phone passwords a sign of trust?'),
    R.mc('rom_dates', 'Remembering small dates (first kiss, first trip) is…', [
      ['essential', 'Essential'],
      ['nice', 'Nice but not vital'],
      ['overrated', 'Overrated'],
      ['hopeless', "I'm hopeless at it"]
    ]),
    R.txt('rom_love_note', 'In one line, what would you write on a love note to me?')
  ];

  var PERSONALITY = [
    P.mc('per_energy', "At a party you're…", [
      ['centre', 'In the middle of the room'],
      ['deep', 'In one deep conversation'],
      ['snacks', 'Near the snacks'],
      ['leave', 'First to leave']
    ], { tags: ['first-date'] }),
    P.tf('per_planner', 'I plan my week in advance.'),
    P.yn('per_small_talk', 'Do you enjoy small talk with strangers?'),
    P.mc('per_conflict', 'When someone upsets you, you…', [
      ['now', 'Say it immediately'],
      ['day', 'Need a day first'],
      ['write', 'Write it down'],
      ['drop', 'Let it go']
    ]),
    P.emoji('per_mood', "Pick today's mood.", [
      ['😄', 'Bright'],
      ['😌', 'Calm'],
      ['😬', 'Awkward'],
      ['😴', 'Tired']
    ]),
    P.txt('per_proud', 'What are you quietly proud of?', { tags: ['brief-example'] }),
    P.mc('per_morning', 'My morning routine is…', [
      ['strict', 'Strict and timed'],
      ['chaos', 'Beautiful chaos'],
      ['coffee', 'Coffee first, plan later'],
      ['none', 'What routine?']
    ]),
    P.tf('per_late', "I'm usually late."),
    P.mc('per_humour', 'Your humour is mostly…', [
      ['dry', 'Dry'],
      ['silly', 'Silly'],
      ['dark', 'Dark'],
      ['puns', 'Puns, always puns']
    ]),
    P.yn('per_cry_movies', 'Do sad films make you cry?'),
    P.txt('per_habit', 'What habit are you trying to break?'),
    P.mc('per_gift', 'Your ideal gift is…', [
      ['useful', 'Something useful'],
      ['made', 'Something handmade'],
      ['experience', 'An experience'],
      ['surprise', 'Surprise me']
    ]),
    P.tf('per_battery', 'I panic when my phone battery drops below 20%.'),
    P.mc('per_social_battery', 'After a big social day you need…', [
      ['people', 'More people'],
      ['silence', 'Total silence'],
      ['walk', 'A long walk'],
      ['nap', 'A nap']
    ]),
    P.yn('per_dishwasher', 'Do you care how the dishwasher is loaded?'),
    P.txt('per_advice', "What's the best advice you've ever ignored?",
      { weight: 2 }),
    P.mc('per_decisions', 'Big decisions take you…', [
      ['minutes', 'Minutes'],
      ['sheet', 'A spreadsheet'],
      ['friend', "A friend's opinion"],
      ['forever', 'Forever']
    ]),
    P.emoji('per_comfort', 'Pick your comfort emoji.', [
      ['🫂', 'A hug'],
      ['🍜', 'Warm food'],
      ['🛁', 'A hot bath'],
      ['🎧', 'Headphones on']
    ]),
    P.tf('per_lists', 'Making a list counts as doing the thing.'),
    P.mc('per_home', 'Your ideal home is…', [
      ['flat', 'A city flat'],
      ['garden', 'A house with a garden'],
      ['remote', 'Somewhere remote'],
      ['anywhere', 'Wherever they are']
    ]),
    P.yn('per_competition', 'Do you turn everything into a competition?'),
    P.txt('per_irrational', "What's your most irrational fear?"),
    P.mc('per_desk', 'Your desk right now is…', [
      ['spotless', 'Spotless'],
      ['chaos', 'Organised chaos'],
      ['cups', 'A museum of cups'],
      ['none', "I don't have a desk"]
    ]),
    P.tf('per_song_repeat', 'I replay one song for weeks.'),
    P.txt('per_routine_change', "What's one thing you'd change about your daily routine?")
  ];

  var FUTURE = [
    F.mc('fut_five_years', 'Where do you see us in five years?', [
      ['settled', 'Settled somewhere we chose'],
      ['travelling', 'Still travelling'],
      ['home', 'Building a home'],
      ['unknown', 'No idea, but together']
    ], { weight: 3, tags: ['brief-example'] }),
    F.tf('fut_kids', 'I want children (or more of them) one day.'),
    F.yn('fut_marriage', 'Does marriage matter to you?'),
    F.txt('fut_dream', "What's the dream you'd chase if money didn't exist?",
      { weight: 2 }),
    F.mc('fut_city', "The place you'd most want to live is…", [
      ['here', 'Right here'],
      ['coast', 'By the coast'],
      ['bigcity', 'A big city'],
      ['abroad', 'Abroad']
    ]),
    F.yn('fut_move', 'Would you move country for the right person?'),
    F.mc('fut_money', 'Money is mostly for…', [
      ['security', 'Security'],
      ['experiences', 'Experiences'],
      ['freedom', 'Freedom'],
      ['others', 'Helping others']
    ]),
    F.tf('fut_savings', "I'd rather save now than spend on a big trip."),
    F.txt('fut_old', 'Describe us at 70.'),
    F.mc('fut_career', 'Your ideal work life is…', [
      ['steady', 'A steady job I like'],
      ['business', 'My own business'],
      ['creative', 'A creative hustle'],
      ['life', 'Work is not the point of life']
    ]),
    F.yn('fut_pets', 'Are pets part of the future?'),
    F.mc('fut_home', 'A home needs…', [
      ['plants', 'Plants everywhere'],
      ['books', 'Books everywhere'],
      ['people', 'People coming and going'],
      ['quiet', 'Peace and quiet']
    ]),
    F.tf('fut_no_nightlife', 'I could live somewhere with no nightlife.'),
    F.txt('fut_fear', 'What worries you most about the future?',
      { weight: 2, subjective: true }),
    F.mc('fut_weekend', 'Our future weekends look like…', [
      ['markets', 'Markets and cooking'],
      ['sport', 'Sport and outdoors'],
      ['roadtrips', 'Road trips'],
      ['nothing', 'Doing nothing, together']
    ]),
    F.yn('fut_shared_money', 'Should couples share all their money?'),
    F.mc('fut_holidays', 'Holidays with family are…', [
      ['sacred', 'Sacred'],
      ['optional', 'Optional'],
      ['stress', 'Stressful'],
      ['best', 'The best part']
    ]),
    F.tf('fut_travel', 'I want to see at least ten more countries.'),
    F.txt('fut_promise', 'What promise do you most want us to keep?',
      { weight: 2 }),
    F.mc('fut_parenting', 'The hardest part of parenting would be…', [
      ['sleep', 'Losing sleep'],
      ['money', 'The money'],
      ['patience', 'Patience'],
      ['lettinggo', 'Letting go']
    ]),
    F.yn('fut_career_move', 'Would you move for my career?'),
    F.mc('fut_retirement', 'Retirement looks like…', [
      ['beach', 'A small place by the sea'],
      ['farm', 'A little farm'],
      ['city', 'A city flat'],
      ['working', 'Still working on something']
    ]),
    F.tf('fut_plans', 'I like having the next two holidays planned.'),
    F.txt('fut_bucket', 'Name one thing on your bucket list.'),
    F.emoji('fut_future', 'Pick the emoji for our future.', [
      ['🌱', 'Growing'],
      ['🏡', 'Home'],
      ['🌍', 'Adventures'],
      ['✨', 'Something magic']
    ])
  ];

  var FUNNY = [
    U.txt('fun_argue', "What's the silliest thing we've ever argued about?",
      { tags: ['brief-example'] }),
    U.mc('fun_pizza', 'Pineapple on pizza is…', [
      ['crime', 'A crime'],
      ['genius', 'Genius'],
      ['fine', 'Fine, honestly'],
      ['dontcare', "I don't care"]
    ]),
    U.tf('fun_socks', 'Socks with sandals is a valid lifestyle.'),
    U.yn('fun_sing', 'Do you sing in the shower?'),
    U.mc('fun_superpower', 'Pick a useless superpower.', [
      ['pigeons', 'Talk to pigeons'],
      ['parking', 'Always find parking'],
      ['toast', 'Never burn toast'],
      ['laundry', 'Instant laundry']
    ]),
    U.emoji('fun_laugh', 'How do you laugh?', [
      ['😂', 'Loud and long'],
      ['🤣', 'Silent, shaking'],
      ['😏', 'A quiet smirk'],
      ['🐭', 'A tiny squeak']
    ]),
    U.tf('fun_movie_talk', 'I talk during films.'),
    U.mc('fun_snack', 'The correct midnight snack is…', [
      ['cereal', 'Cereal'],
      ['leftovers', 'Cold leftovers'],
      ['toast', 'Toast'],
      ['nothing', 'Going back to sleep']
    ]),
    U.yn('fun_dance', "Do you dance when nobody's watching?"),
    U.txt('fun_weird', "What's the weirdest thing you've googled?"),
    U.mc('fun_alarm', 'How many alarms do you set?', [
      ['one', 'One'],
      ['three', 'Three'],
      ['seven', 'Seven or more'],
      ['none', 'None']
    ]),
    U.tf('fun_wifi', 'No wifi counts as an emergency.'),
    U.mc('fun_typo', 'A typo in a text makes you…', [
      ['fix', 'Fix it fast'],
      ['again', 'Send a second text'],
      ['leave', 'Leave it'],
      ['blame', 'Blame autocorrect']
    ]),
    U.yn('fun_spicy', 'Is spicy food a personality trait?'),
    U.txt('fun_habit_laugh', 'Which of my habits secretly makes you laugh?',
      { tags: ['brief-example'] }),
    U.mc('fun_game', 'Game night means…', [
      ['board', 'Board games'],
      ['cards', 'Cards'],
      ['video', 'Video games'],
      ['rules', 'Arguing about the rules']
    ]),
    U.tf('fun_plants', 'I talk to plants or pets like people.'),
    U.mc('fun_sleep', 'Your sleep position is…', [
      ['starfish', 'Starfish'],
      ['burrito', 'Burrito'],
      ['cuddle', 'Cuddler'],
      ['edge', 'Edge of the bed']
    ]),
    U.yn('fun_umbrella', 'Do you own an umbrella you can actually find?'),
    U.txt('fun_impression', 'Do your best impression of me in one line.'),
    U.mc('fun_queue', "You're in a queue. You…", [
      ['phone', 'Check your phone'],
      ['chat', 'Chat to the stranger'],
      ['sigh', 'Sigh loudly'],
      ['leave', 'Leave and come back later']
    ]),
    U.tf('fun_karaoke', 'Karaoke is a competitive sport.'),
    U.emoji('fun_takeaway', 'Pick our takeaway tonight.', [
      ['🍕', 'Pizza'],
      ['🍜', 'Noodles'],
      ['🍗', 'Chicken'],
      ['🌮', 'Tacos']
    ]),
    U.yn('fun_binge', 'Have you ever finished a series in one day?'),
    U.txt('fun_nickname', "What's the most ridiculous nickname you'd answer to?")
  ];

  var DEEP = [
    D.mc('deep_comfort', "When you're sad you want…", [
      ['company', 'Company'],
      ['space', 'Space'],
      ['distraction', 'A distraction'],
      ['held', 'To be held']
    ], { subjective: true }),
    D.txt('deep_fear', "What's a fear you rarely say out loud?",
      { weight: 2, subjective: true }),
    D.yn('deep_trust', 'Do you trust easily?', { subjective: true }),
    D.mc('deep_apology', 'The hardest thing to say is…', [
      ['sorry', 'Sorry'],
      ['help', 'I need help'],
      ['wrong', 'I was wrong'],
      ['love', 'I love you']
    ], { subjective: true }),
    D.txt('deep_sad', 'How do you want to be comforted when you\'re sad?',
      { weight: 2, subjective: true, tags: ['brief-example'] }),
    D.tf('deep_open', 'I find it easy to say what I actually feel.',
      { subjective: true }),
    D.mc('deep_past', 'Your past made you…', [
      ['softer', 'Softer'],
      ['guarded', 'More guarded'],
      ['braver', 'Braver'],
      ['patient', 'More patient']
    ], { subjective: true }),
    D.yn('deep_secrets', 'Are some things better kept from a partner?',
      { subjective: true }),
    D.txt('deep_memory', "What's your happiest memory of us?",
      { weight: 2, tags: ['brief-example'] }),
    D.mc('deep_forgive', "What's hardest to forgive?", [
      ['lies', 'Lies'],
      ['distance', 'Distance'],
      ['cruelty', 'Cruelty'],
      ['absence', 'Not showing up']
    ], { subjective: true }),
    D.tf('deep_cry', 'I cry more than people think.', { subjective: true }),
    D.txt('deep_never_told', "What's something you've never told anyone?",
      { weight: 3, subjective: true, tags: ['brief-example'] }),
    D.mc('deep_growth', 'You grow most when…', [
      ['challenged', "You're challenged"],
      ['rested', "You're rested"],
      ['loved', "You're loved"],
      ['alone', "You're alone"]
    ], { subjective: true }),
    D.yn('deep_change', 'Do you believe people can truly change?',
      { subjective: true }),
    D.mc('deep_lonely', 'Loneliness feels like…', [
      ['room', 'A quiet room'],
      ['party', 'A crowded party'],
      ['text', 'An unanswered text'],
      ['sunday', 'Sunday evening']
    ], { subjective: true }),
    D.txt('deep_need', 'What do you need that you never ask for?',
      { weight: 2, subjective: true }),
    D.tf('deep_honest', "I'd rather be honest than easy to love.",
      { subjective: true }),
    D.mc('deep_legacy', "You'd like to be remembered as…", [
      ['kind', 'Kind'],
      ['brave', 'Brave'],
      ['funny', 'Funny'],
      ['present', 'Someone who showed up']
    ], { subjective: true }),
    D.yn('deep_regret', "Do you have a regret you'd undo?", { subjective: true }),
    D.txt('deep_family', 'What did your family teach you about love?',
      { weight: 2, subjective: true }),
    D.mc('deep_hard_year', 'The hardest year taught you…', [
      ['limits', 'Your limits'],
      ['patience', 'Patience'],
      ['lettinggo', 'Letting go'],
      ['asking', 'Asking for help']
    ], { subjective: true }),
    D.tf('deep_fine', "When someone says 'I'm fine', I believe them.",
      { subjective: true }),
    D.mc('deep_arguments', 'In an argument you most need…', [
      ['heard', 'To be heard'],
      ['right', 'To be right'],
      ['resolution', 'A resolution'],
      ['hug', 'A hug']
    ], { subjective: true }),
    D.txt('deep_hope', 'What are you secretly hoping for right now?',
      { subjective: true }),
    D.emoji('deep_heart', 'Pick what your heart needs most.', [
      ['🫂', 'Closeness'],
      ['🌤️', 'Lightness'],
      ['🕯️', 'Quiet'],
      ['🎈', 'Play']
    ], { subjective: true })
  ];

  var QUESTION_BANK = ROMANTIC.concat(PERSONALITY, FUTURE, FUNNY, DEEP);

  /* ------------------------------------------------------------------ */
  /* Indexes                                                             */
  /* ------------------------------------------------------------------ */

  var BY_ID = {};
  QUESTION_BANK.forEach(function (q) { BY_ID[q.id] = q; });

  var BY_CATEGORY = {};
  LQ.CATEGORY_KEYS.forEach(function (key) { BY_CATEGORY[key] = []; });
  QUESTION_BANK.forEach(function (q) {
    if (!BY_CATEGORY[q.category]) BY_CATEGORY[q.category] = [];
    BY_CATEGORY[q.category].push(q);
  });

  function getQuestionById(id) {
    if (id === null || id === undefined) return null;
    return BY_ID[String(id)] || null;
  }

  function questionsByCategory(cat) {
    return (BY_CATEGORY[cat] || []).slice();
  }

  /* ------------------------------------------------------------------ */
  /* Daily questions                                                     */
  /* ------------------------------------------------------------------ */

  var DAILY_IDS = [
    'rom_first_impression',
    'rom_small_thing',
    'per_proud',
    'fun_weird',
    'deep_hope',
    'fut_bucket',
    'rom_hard_day',
    'deep_need',
    'fun_nickname',
    'rom_ideal_date'
  ];

  var DAILY_QUESTIONS = DAILY_IDS.map(getQuestionById).filter(Boolean);

  function toDate(value) {
    if (value instanceof Date && !isNaN(value.getTime())) return value;
    if (typeof value === 'number' && isFinite(value)) return new Date(value);
    if (typeof value === 'string') {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      var parsed = new Date(value);
      if (!isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  }

  /** Stable local-calendar day number, so the same date always gives the same question. */
  function dayNumber(value) {
    var d = toDate(value);
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  }

  function DAILY_QUESTION_FOR(date) {
    if (!DAILY_QUESTIONS.length) return null;
    var idx = dayNumber(date);
    var i = ((idx % DAILY_QUESTIONS.length) + DAILY_QUESTIONS.length) % DAILY_QUESTIONS.length;
    return DAILY_QUESTIONS[i];
  }

  /* ------------------------------------------------------------------ */
  /* Random selection                                                    */
  /* ------------------------------------------------------------------ */

  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  function randomQuestions(n, opts) {
    opts = opts || {};
    var cats = Array.isArray(opts.categories) && opts.categories.length
      ? opts.categories : null;
    var types = Array.isArray(opts.types) && opts.types.length
      ? opts.types : null;
    var pool = QUESTION_BANK.filter(function (q) {
      if (cats && cats.indexOf(q.category) === -1) return false;
      if (types && types.indexOf(q.type) === -1) return false;
      return true;
    });
    var count = Math.max(0, Math.min(Math.floor(Number(n) || 0), pool.length));
    return shuffle(pool.slice()).slice(0, count);
  }

  /* ------------------------------------------------------------------ */
  /* Quest templates                                                     */
  /* ------------------------------------------------------------------ */

  var QUEST_TEMPLATES = [
    {
      key: 'first_date',
      title: 'First Date Spark',
      category: 'romantic',
      blurb: 'Light, warm questions for the beginning of something.',
      questionIds: [
        'rom_first_impression', 'rom_ideal_date', 'rom_love_language',
        'rom_text_rhythm', 'rom_song_emoji', 'per_energy',
        'per_social_battery', 'per_humour', 'fun_pizza',
        'fun_superpower', 'fun_laugh', 'fun_nickname',
        'deep_comfort', 'deep_trust'
      ]
    },
    {
      key: 'anniversary',
      title: 'Anniversary Deep Dive',
      category: 'deep',
      blurb: 'Look back together, then look forward.',
      questionIds: [
        'rom_anniversary', 'rom_first_impression', 'rom_small_thing',
        'rom_compliment', 'rom_love_note', 'per_proud',
        'deep_memory', 'deep_family', 'deep_need', 'deep_hope',
        'fut_five_years', 'fut_old', 'fun_argue',
        'rom_song_emoji', 'deep_sad'
      ]
    },
    {
      key: 'long_distance',
      title: 'Long Distance Check-In',
      category: 'future',
      blurb: 'For the miles in between.',
      questionIds: [
        'rom_long_distance', 'rom_text_rhythm', 'rom_space',
        'fut_move', 'fut_city', 'fut_travel', 'fut_retirement',
        'deep_trust', 'deep_open', 'deep_lonely', 'deep_fear',
        'per_social_battery', 'per_battery', 'fut_bucket'
      ]
    },
    {
      key: 'just_for_laughs',
      title: 'Just For Laughs',
      category: 'funny',
      blurb: 'No deep talks. Only nonsense.',
      questionIds: [
        'fun_pizza', 'fun_superpower', 'fun_alarm', 'fun_typo',
        'fun_game', 'fun_sleep', 'fun_queue', 'fun_karaoke',
        'fun_snack', 'per_late', 'per_dishwasher', 'per_lists',
        'fun_movie_talk', 'per_battery'
      ]
    },
    {
      key: 'future_together',
      title: 'Future Together',
      category: 'future',
      blurb: 'The big, honest, practical stuff.',
      questionIds: [
        'fut_kids', 'fut_marriage', 'fut_money', 'fut_home',
        'fut_weekend', 'fut_parenting', 'fut_retirement', 'fut_plans',
        'fut_promise', 'fut_old', 'fut_future', 'deep_regret',
        'deep_change', 'rom_space', 'rom_cuddle', 'per_planner'
      ]
    }
  ];

  /* ------------------------------------------------------------------ */
  /* Custom questions                                                    */
  /* ------------------------------------------------------------------ */

  function randomToken(len) {
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var out = '';
    for (var i = 0; i < len; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  function makeCustomQuestion(spec) {
    spec = spec || {};
    var text = typeof spec.text === 'string' ? spec.text.trim() : '';
    if (!text) throw new TypeError('makeCustomQuestion needs question text');

    var category = (CATEGORY_BY_KEY[spec.category] || spec.category === 'custom')
      ? spec.category
      : 'romantic';
    var type = spec.type || 'text';
    var options = [];

    if (type === 'tf' || type === 'yesno') {
      options = withBinaryOptions(type);
    } else if (type === 'mc' || type === 'emoji') {
      options = (Array.isArray(spec.options) ? spec.options : []).map(function (o, i) {
        if (typeof o === 'string') return { v: String.fromCharCode(97 + i), label: o };
        return {
          v: String(o.v !== undefined ? o.v : String.fromCharCode(97 + i)),
          label: String(o.label || o.v || 'Option ' + (i + 1)),
          sim: Array.isArray(o.sim) ? o.sim.slice() : []
        };
      });
    }

    return {
      id: 'custom_' + randomToken(10),
      category: category,
      type: type,
      text: text,
      hint: spec.hint ? String(spec.hint) : '',
      options: options,
      subjective: spec.subjective !== undefined ? !!spec.subjective : type === 'text',
      weight: clampWeight(spec.weight),
      tags: Array.isArray(spec.tags) ? spec.tags.slice() : [],
      custom: true
    };
  }

  /* ------------------------------------------------------------------ */
  /* Exports                                                             */
  /* ------------------------------------------------------------------ */

  LQ.QUESTION_BANK = QUESTION_BANK;
  LQ.getQuestionById = getQuestionById;
  LQ.questionsByCategory = questionsByCategory;
  LQ.DAILY_QUESTIONS = DAILY_QUESTIONS;
  LQ.DAILY_QUESTION_FOR = DAILY_QUESTION_FOR;
  LQ.randomQuestions = randomQuestions;
  LQ.QUEST_TEMPLATES = QUEST_TEMPLATES;
  LQ.makeCustomQuestion = makeCustomQuestion;
})();
