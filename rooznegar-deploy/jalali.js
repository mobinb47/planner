/**
 * Exact Jalali (Iranian / Shamsi) Calendar Engine
 * Based on the standard 33-year / Borkowski astronomical cycle algorithm (jalaali-js).
 * Works 100% offline with zero external dependencies.
 */

(function (global) {
  'use strict';

  const PERSIAN_MONTHS = [
    'فروردین',
    'اردیبهشت',
    'خرداد',
    'تیر',
    'مرداد',
    'شهریور',
    'مهر',
    'آبان',
    'آذر',
    'دی',
    'بهمن',
    'اسفند',
  ];

  // Iranian week starts on Saturday (شنبه = 0) and ends on Friday (جمعه = 6)
  const PERSIAN_WEEKDAYS = [
    'شنبه',
    'یک‌شنبه',
    'دوشنبه',
    'سه‌شنبه',
    'چهارشنبه',
    'پنج‌شنبه',
    'جمعه',
  ];

  const PERSIAN_WEEKDAYS_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

  const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

  function toPersianDigits(input) {
    if (input === null || input === undefined) return '';
    return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function div(a, b) {
    return ~~(a / b);
  }

  function mod(a, b) {
    return a - ~~(a / b) * b;
  }

  const BREAKS = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
    2192, 2262, 2324, 2394, 2456, 3178,
  ];

  function jalCal(jy) {
    let bl = BREAKS.length;
    let gy = jy + 621;
    let leapJ = -14;
    let jp = BREAKS[0];
    let jm, jump, leap, leapG, march, n, i;

    if (jy < jp || jy >= BREAKS[bl - 1]) {
      throw new Error('Invalid Jalaali year ' + jy);
    }

    for (i = 1; i < bl; i += 1) {
      jm = BREAKS[i];
      jump = jm - jp;
      if (jy < jm) break;
      leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
      jp = jm;
    }
    n = jy - jp;

    leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) {
      leapJ += 1;
    }

    leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    march = 20 + leapJ - leapG;

    if (jump - n < 6) {
      n = n - jump + div(jump + 4, 33) * 33;
    }
    leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) {
      leap = 4;
    }

    return { leap, gy, march };
  }

  function g2d(gy, gm, gd) {
    let d =
      div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
      div(153 * mod(gm + 9, 12) + 2, 5) +
      gd -
      34840408;
    d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
    return d;
  }

  function d2g(jdn) {
    let j = 4 * jdn + 139361631;
    j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    let i = div(mod(j, 1461), 4) * 5 + 308;
    let gd = div(mod(i, 153), 5) + 1;
    let gm = mod(div(i, 153), 12) + 1;
    let gy = div(j, 1461) - 100100 + div(8 - gm, 6);
    return { gy, gm, gd };
  }

  function j2d(jy, jm, jd) {
    const r = jalCal(jy);
    return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
  }

  function d2j(jdn) {
    const gy = d2g(jdn).gy;
    let jy = gy - 621;
    const r = jalCal(jy);
    const jdn1f = g2d(gy, 3, r.march);
    let jd, jm, k;

    k = jdn - jdn1f;
    if (k >= 0) {
      if (k <= 185) {
        jm = 1 + div(k, 31);
        jd = mod(k, 31) + 1;
        return { jy, jm, jd };
      } else {
        k -= 186;
      }
    } else {
      jy -= 1;
      k += 179;
      if (r.leap === 1) k += 1;
    }
    jm = 7 + div(k, 30);
    jd = mod(k, 30) + 1;
    return { jy, jm, jd };
  }

  function toJalaali(gy, gm, gd) {
    if (gy instanceof Date) {
      return d2j(g2d(gy.getFullYear(), gy.getMonth() + 1, gy.getDate()));
    }
    return d2j(g2d(gy, gm, gd));
  }

  function toGregorian(jy, jm, jd) {
    return d2g(j2d(jy, jm, jd));
  }

  function isLeapJalaaliYear(jy) {
    return jalCal(jy).leap === 0;
  }

  function jalaaliMonthLength(jy, jm) {
    if (jm <= 6) return 31;
    if (jm <= 11) return 30;
    return isLeapJalaaliYear(jy) ? 30 : 29;
  }

  /**
   * Returns Iranian weekday index: 0 = شنبه, 1 = یک‌شنبه, ..., 6 = جمعه
   */
  function getPersianWeekday(jy, jm, jd) {
    const g = toGregorian(jy, jm, jd);
    const date = new Date(g.gy, g.gm - 1, g.gd);
    // JS getDay(): 0 = Sun, 1 = Mon, ..., 6 = Sat
    // Convert so Sat (6) -> 0, Sun (0) -> 1, ..., Fri (5) -> 6
    return (date.getDay() + 1) % 7;
  }

  function toDateKey(jy, jm, jd) {
    return `${jy}-${pad2(jm)}-${pad2(jd)}`;
  }

  function parseDateKey(key) {
    const [jy, jm, jd] = key.split('-').map(Number);
    return { jy, jm, jd };
  }

  function addDaysJalaali(jy, jm, jd, delta) {
    const jdn = j2d(jy, jm, jd) + delta;
    return d2j(jdn);
  }

  function getTodayJalaali() {
    return toJalaali(new Date());
  }

  function formatJalaliFull(jy, jm, jd) {
    const wd = PERSIAN_WEEKDAYS[getPersianWeekday(jy, jm, jd)];
    const month = PERSIAN_MONTHS[jm - 1];
    return `${wd}، ${toPersianDigits(jd)} ${month} ${toPersianDigits(jy)}`;
  }

  function formatGregorianSub(jy, jm, jd) {
    const g = toGregorian(jy, jm, jd);
    const d = new Date(g.gy, g.gm - 1, g.gd);
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  function getJalaliWeekRange(jy, jm, jd) {
    const wd = getPersianWeekday(jy, jm, jd);
    const start = addDaysJalaali(jy, jm, jd, -wd);
    const days = [];
    for (let i = 0; i < 7; i++) {
      days.push(addDaysJalaali(start.jy, start.jm, start.jd, i));
    }
    return days;
  }

  const PERSIAN_EVENTS = {
    '1-1': { title: 'عید نوروز', holiday: true },
    '1-2': { title: 'عید نوروز', holiday: true },
    '1-3': { title: 'عید نوروز', holiday: true },
    '1-4': { title: 'عید نوروز', holiday: true },
    '1-12': { title: 'روز جمهوری اسلامی', holiday: true },
    '1-13': { title: 'روز طبیعت (سیزده‌بدر)', holiday: true },
    '3-14': { title: 'رحلت امام خمینی (ره)', holiday: true },
    '3-15': { title: 'قیام ۱۵ خرداد', holiday: true },
    '9-30': { title: 'شب یلدا', holiday: false },
    '11-22': { title: 'پیروزی انقلاب اسلامی', holiday: true },
    '12-29': { title: 'روز ملی شدن صنعت نفت', holiday: true },
  };

  function getJalaliEvent(jm, jd) {
    return PERSIAN_EVENTS[`${jm}-${jd}`] || null;
  }

  global.Jalali = {
    PERSIAN_MONTHS,
    PERSIAN_WEEKDAYS,
    PERSIAN_WEEKDAYS_SHORT,
    toPersianDigits,
    toJalaali,
    toGregorian,
    isLeapJalaaliYear,
    jalaaliMonthLength,
    getPersianWeekday,
    toDateKey,
    parseDateKey,
    addDaysJalaali,
    getTodayJalaali,
    formatJalaliFull,
    formatGregorianSub,
    getJalaliWeekRange,
    getJalaliEvent,
  };
})(typeof window !== 'undefined' ? window : globalThis);
