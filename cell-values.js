/*
 * Turns the text typed into a cell into a value, and a value back into text.
 *
 * Dates and times are stored as Excel does it: a date is the number of days since
 * 30 December 1899, and a time is the fraction of a day, so 12:00 is 0.5.
 * That is what makes =B2-A2 and =A2+TIME(2,30,0) work.
 *
 * CellValues.parse('8 AM') returns { value: 0.333..., format: 'time12' }.
 * CellValues.show(0.5, 'time') returns '12:00:00'.
 */
window.CellValues = (() => {
    const DAY = 24 * 60 * 60 * 1000;
    const START = Date.UTC(1899, 11, 30);
    const LAST = 2958465; // 31/12/9999
    const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const two = (number) => String(number).padStart(2, '0');

    // -------- DATES AND TIMES AS NUMBERS --------
    // Months and days outside their range roll over, as in Excel's DATE
    function dateNumber(year, month, day) {
        const date = new Date(0);
        date.setUTCFullYear(year, month - 1, day);
        return Math.round((date.getTime() - START) / DAY);
    }

    function dateParts(number) {
        const date = new Date(START + Math.floor(number) * DAY);
        return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
    }

    function timeParts(number) {
        const seconds = Math.round((number - Math.floor(number)) * 86400) % 86400;
        return { hour: Math.floor(seconds / 3600), minute: Math.floor(seconds / 60) % 60, second: seconds % 60 };
    }

    function now() {
        const date = new Date();
        return dateNumber(date.getFullYear(), date.getMonth() + 1, date.getDate()) +
            (date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds()) / 86400;
    }

    // -------- READING TYPED TEXT --------
    function readNumber(text) {
        if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return Number(text);
        // 1,250 and 1,00,000
        if (/^[+-]?\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(text)) return Number(text.replace(/,/g, ''));
        return null;
    }

    // Day first, as written in India: 28/12/2026, 28-12-26, 28 Dec 2026. Also 2026-12-28.
    function readDate(text) {
        let year, month, day;
        let match = text.match(/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/);
        if (match) [year, month, day] = [match[1], match[3], match[4]];
        else if ((match = text.match(/^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/))) [day, month, year] = [match[1], match[3], match[4]];
        else if ((match = text.match(/^(\d{1,2})[- ]([a-z]{3,9})[- ,]+(\d{4}|\d{2})$/i))) {
            const name = match[2].toLowerCase();
            [day, month, year] = [match[1], MONTHS.findIndex(full => full === name || full.slice(0, 3) === name) + 1, match[3]];
        } else return null;
        year = Number(year) + (String(year).length === 2 ? 2000 : 0);
        const number = dateNumber(year, Number(month), Number(day));
        // 31/02/2026 is not a date, so it stays text
        const real = dateParts(number);
        return year >= 1900 && real.month === Number(month) && real.day === Number(day) ? number : null;
    }

    // 14:30, 12:23:51, 8 AM, 8:30 pm
    function readTime(text) {
        const match = text.match(/^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*([ap]m)?$/i);
        if (!match || (match[2] === undefined && !match[4])) return null;
        let hour = Number(match[1]);
        const [minute, second] = [Number(match[2] || 0), Number(match[3] || 0)];
        if (minute > 59 || second > 59 || hour > 23) return null;
        if (match[4]) {
            if (hour < 1 || hour > 12) return null;
            hour = hour % 12 + (match[4].toLowerCase() === 'pm' ? 12 : 0);
        }
        return { value: (hour * 3600 + minute * 60 + second) / 86400, format: match[4] ? 'time12' : 'time' };
    }

    // Text that is not wholly a number, date or time stays text, so "7th class" is not 7
    function parse(typed) {
        const text = typed.trim();
        const number = readNumber(text);
        if (number !== null) return { value: number };
        const percent = text.endsWith('%') ? readNumber(text.slice(0, -1).trim()) : null;
        if (percent !== null) return { value: percent / 100, format: 'percent' };
        const time = readTime(text);
        if (time) return time;
        const date = readDate(text);
        if (date !== null) return { value: date, format: 'date' };
        const [, day, clock] = text.match(/^(.*\d)\s+(\d{1,2}:.*)$/) || [];
        if (day) {
            const [date, time] = [readDate(day), readTime(clock)];
            if (date !== null && time) return { value: date + time.value, format: 'datetime' };
        }
        return { value: typed };
    }

    // The number a stored value stands for, or NaN
    function toNumber(value) {
        if (typeof value === 'number') return value;
        const parsed = typeof value === 'string' ? parse(value).value : NaN;
        return typeof parsed === 'number' ? parsed : NaN;
    }

    // -------- SHOWING A VALUE --------
    const FORMATS = {
        date: (number) => {
            const { year, month, day } = dateParts(number);
            return `${two(day)}/${two(month)}/${year}`;
        },
        time: (number) => {
            const { hour, minute, second } = timeParts(number);
            return `${two(hour)}:${two(minute)}:${two(second)}`;
        },
        time12: (number) => {
            const { hour, minute, second } = timeParts(number);
            return `${hour % 12 || 12}:${two(minute)}${second ? ':' + two(second) : ''} ${hour < 12 ? 'AM' : 'PM'}`;
        },
        datetime: (number) => {
            // Round to the second first, so 23:59:59.9 moves the date as well
            const rounded = Math.round(number * 86400) / 86400;
            return `${FORMATS.date(rounded)} ${FORMATS.time(rounded)}`;
        }
    };

    const isDateOrTime = (format) => Object.hasOwn(FORMATS, format);

    // Null when the value cannot be shown as a date or time
    function show(value, format) {
        const number = toNumber(value);
        if (!isDateOrTime(format) || Number.isNaN(number) || Math.abs(number) > LAST) return null;
        if (number >= 0) return FORMATS[format](number);
        // A negative time is a difference, such as an end before a start
        return format === 'time' || format === 'time12' ? '-' + FORMATS.time(-number) : null;
    }

    return { parse, show, toNumber, isDateOrTime, dateNumber, dateParts, timeParts, now };
})();
