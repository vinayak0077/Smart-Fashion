// @path: src/admin/lib/download-text.js
/**
 * download-text.js (PLAN_P8-B 033, added): saves text as a file on the person's computer (CSV template and export).
 * A UTF-8 byte order mark is added to CSV files so Excel shows rupee signs and accents correctly.
 */
export function downloadTextFile(filename, text, type = 'text/plain') {
  const bom = type === 'text/csv' ? '\uFEFF' : '';
  const blob = new Blob([bom, text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// END OF FILE
