// Adds one variant of a second report (another exchange's data) to the main report Charts shows.
// Uso: node scripts/merge-variant.mjs <informe principal> <informe extra> <clave en el extra> <clave nueva> <setup> [nota]
// Ejemplo (Momentum sobre Binance):
//   ONLY_VARIANTS=mom-current node --import ./test/register.mjs scripts/vwap-backtest.ts <datos binance> /tmp/binance.json
//   node scripts/merge-variant.mjs public/backtest/vwap-reversion.json /tmp/binance.json mom-current mom-binance momentum_binance "…"
import fs from "node:fs";

const [mainFile, extraFile, fromKey, newKey, setup, note] = process.argv.slice(2);
const main = JSON.parse(fs.readFileSync(mainFile, "utf8"));
const extra = JSON.parse(fs.readFileSync(extraFile, "utf8"));
const v = extra.variants.find((x) => x.key === fromKey);
if (!v) throw new Error(`No está la variante ${fromKey}`);
Object.assign(v, { key: newKey, setup, version: "current", label: "Current", symbol: extra.data.symbol, aliases: undefined });
if (note) v.note = note;
// The extra data's own split between analysis and validation.
v.cut = extra.cut;
main.variants = main.variants.filter((x) => x.key !== newKey);
const at = main.variants.findIndex((x) => x.setup === "amd");
main.variants.splice(at < 0 ? main.variants.length : at, 0, v);
fs.writeFileSync(mainFile, JSON.stringify(main));
console.log(`${newKey}: ${v.trades.length} trades, ${v.summary.all.expR}R →`, mainFile);
