// CSV helpers for organiser exports. Pure functions, shared by the browser and the automated tests.

// Long digit strings (UTR, phone) are written as ="…" so spreadsheets keep every digit instead of 4.12346E+11.
export const asText = (value) => ({ text: value == null ? '' : String(value).replace(/"/g, '') });

export function csvCell(value) {
  if (value && typeof value === 'object') return value.text ? `"=""${value.text}"""` : '';
  let text = value == null ? '' : String(value);
  // Spreadsheet apps treat a leading = + - @ (also after spaces, or a tab/CR) as a formula: keep entered text as plain text.
  if (/^[\s]*[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Rows -> CSV text with a BOM (so Excel reads UTF-8) and CRLF line ends.
export const csvText = (rows) => '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';

const pad = (n) => String(n).padStart(2, '0');
export const isoTime = (millis) => {
  if (!millis) return '';
  const d = new Date(millis);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Starts a download of the CSV in the browser.
export function downloadCsv(rows, filename) {
  const url = URL.createObjectURL(new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
