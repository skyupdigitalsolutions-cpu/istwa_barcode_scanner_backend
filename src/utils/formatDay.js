const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });

// 31-12-2026
export const formatDay = (value) => day.format(new Date(value)).replaceAll('/', '-');
