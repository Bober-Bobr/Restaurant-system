// The handful of words a PUBLISHED page prints (a plaque, a block invitation).
//
// They live in utils/translate.ts with everything else, but that module is the
// whole admin product's dictionary in three languages — 66 kB gzipped — and a
// plaque behind an NFC tag needs six Russian strings from it. Importing it put
// all of it on the critical path of every tap. `publicStrings.test.ts` holds
// these equal to translate.ts, so changing a word there and not here fails.
export const PUBLIC_RU = {
  vc_contact_title: 'Связаться с нами',
  vc_call: 'Позвонить',
  vc_telegram: 'Telegram',
  vc_instagram: 'Instagram',
  website_developed_by: 'Сайт разработан',
  vc_plaque_not_found: 'Эта табличка недоступна.',
} as const;
