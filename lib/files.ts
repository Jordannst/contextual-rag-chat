const EXTENSIONS = ['.pdf', '.docx', '.txt', '.csv', '.xlsx', '.xls'];
export const ACCEPT = EXTENSIONS.join(',');
export const FORMATS = 'PDF, DOCX, TXT, CSV, XLSX or XLS';

export const isSupported = (name: string) => EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension));

export type FileKind = 'pdf' | 'doc' | 'sheet' | 'text' | 'csv' | 'other';

export function fileKind(name: string): FileKind {
  const extension = name.split('.').pop()?.toLowerCase();
  if (extension === 'pdf') return 'pdf';
  if (extension === 'docx') return 'doc';
  if (extension === 'csv') return 'csv';
  if (extension === 'xls' || extension === 'xlsx') return 'sheet';
  if (extension === 'txt') return 'text';
  return 'other';
}

export function formatSize(bytes: number) {
  const kilobytes = bytes / 1024;
  if (kilobytes >= 1024) return `${(kilobytes / 1024).toFixed(1)} MB`;
  return `${kilobytes < 1 ? Math.ceil(kilobytes) : kilobytes.toFixed(1)} KB`;
}

export const countFiles = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;
