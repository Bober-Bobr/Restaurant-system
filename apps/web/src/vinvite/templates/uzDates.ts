// ── Uzbek dates in Chrome ────────────────────────────────────────────────────
// Chrome ships no Uzbek month names. Asked for "12 June 2027" in uz-Latn-UZ it
// answers "2027 M06 12", and fourteen templates ask exactly that — so every
// guest reading in Uzbek on an Android phone saw a date that looks like a serial
// number. Written once, ahead of the template's own script, rather than in
// fourteen copies of the same table.
//
// It steps in only where the browser really has no words for it: Safari, which
// does, keeps its own. Anything but day, month, year and weekday (a clock time)
// goes to the browser as before.
//
// Plain ES5 inside a template literal: no backslashes, no backticks.

export const UZ_DATES = `
  (function () {
    var Real = window.Intl && Intl.DateTimeFormat;
    if (!Real) return;
    var D = new Date(Date.UTC(2027, 5, 12));
    try { if (!/M[0-9]/.test(new Real('uz-Latn-UZ', { month: 'long', day: 'numeric' }).format(D))) return; } catch (e) { return; }
    var MONTHS = ['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentabr','oktabr','noyabr','dekabr'];
    var DAYS = ['yakshanba','dushanba','seshanba','chorshanba','payshanba','juma','shanba'];
    var SHORT = ['Yak','Dush','Sesh','Chor','Pay','Jum','Shan'];
    var KNOWN = { weekday: 1, day: 1, month: 1, year: 1, timeZone: 1 };
    function ours(locale, o) {
      if (String(locale).slice(0, 2) !== 'uz' || !o) return false;
      for (var k in o) if (!KNOWN[k]) return false;
      return !!o.weekday || o.month === 'long' || o.month === 'short';
    }
    function words(o, date) {
      var d = date == null ? new Date() : new Date(date), utc = o.timeZone === 'UTC';
      var day = utc ? d.getUTCDate() : d.getDate(), month = utc ? d.getUTCMonth() : d.getMonth();
      var year = utc ? d.getUTCFullYear() : d.getFullYear(), week = utc ? d.getUTCDay() : d.getDay();
      var name = o.month && (o.month === 'short' ? MONTHS[month].slice(0, 3) : MONTHS[month]);
      var out = [];
      if (o.weekday) out.push((o.weekday === 'long' ? DAYS : SHORT)[week]);
      if (name) out.push(o.day ? day + '-' + name : name);
      else if (o.day) out.push(String(day));
      if (o.year) out.push(String(year));
      return out.length > 1 && name && !o.day && !o.weekday ? out.join(' ') : out.join(', ');
    }
    function Wrapped(locale, o) {
      if (!ours(locale, o)) return new Real(locale, o);
      return { format: function (date) { return words(o, date); }, resolvedOptions: function () { return { locale: 'uz-Latn-UZ' }; } };
    }
    Wrapped.prototype = Real.prototype;
    Wrapped.supportedLocalesOf = Real.supportedLocalesOf;
    Intl.DateTimeFormat = Wrapped;
  })();
`;
