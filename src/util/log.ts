const color = (code: number, s: string) =>
  process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s;

export const log = {
  info: (msg: string) => console.log(`${color(36, 'ℹ')} ${msg}`),
  ok: (msg: string) => console.log(`${color(32, '✔')} ${msg}`),
  warn: (msg: string) => console.warn(`${color(33, '⚠')} ${msg}`),
  error: (msg: string) => console.error(`${color(31, '✖')} ${msg}`),
};
