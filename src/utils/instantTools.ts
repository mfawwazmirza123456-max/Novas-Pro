export type DetectedTool =
  | { kind: 'calculator'; expression?: string }
  | { kind: 'converter'; category: UnitCategory; value: number; from: string; to: string }
  | { kind: 'timer'; seconds: number; mode: 'timer' | 'stopwatch' }
  | { kind: 'color'; hex?: string }
  | { kind: 'translate'; text?: string; targetLang?: string }
  | null;

export type UnitCategory = 'length' | 'weight' | 'temperature' | 'volume' | 'speed' | 'data';

export interface UnitDefinition {
  code: string;
  label: string;
  toBase: (v: number) => number;
  fromBase: (v: number) => number;
}

export const UNIT_CATEGORIES: Record<UnitCategory, { label: string; units: UnitDefinition[] }> = {
  length: {
    label: 'Length',
    units: [
      { code: 'm', label: 'Meters', toBase: (v) => v, fromBase: (v) => v },
      { code: 'km', label: 'Kilometers', toBase: (v) => v * 1000, fromBase: (v) => v / 1000 },
      { code: 'cm', label: 'Centimeters', toBase: (v) => v / 100, fromBase: (v) => v * 100 },
      { code: 'mm', label: 'Millimeters', toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
      { code: 'mi', label: 'Miles', toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344 },
      { code: 'yd', label: 'Yards', toBase: (v) => v * 0.9144, fromBase: (v) => v / 0.9144 },
      { code: 'ft', label: 'Feet', toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048 },
      { code: 'in', label: 'Inches', toBase: (v) => v * 0.0254, fromBase: (v) => v / 0.0254 },
    ],
  },
  weight: {
    label: 'Mass',
    units: [
      { code: 'kg', label: 'Kilograms', toBase: (v) => v, fromBase: (v) => v },
      { code: 'g', label: 'Grams', toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
      { code: 'mg', label: 'Milligrams', toBase: (v) => v / 1e6, fromBase: (v) => v * 1e6 },
      { code: 'lb', label: 'Pounds', toBase: (v) => v * 0.45359237, fromBase: (v) => v / 0.45359237 },
      { code: 'oz', label: 'Ounces', toBase: (v) => v * 0.028349523125, fromBase: (v) => v / 0.028349523125 },
    ],
  },
  temperature: {
    label: 'Temperature',
    units: [
      { code: 'c', label: 'Celsius (°C)', toBase: (v) => v, fromBase: (v) => v },
      { code: 'f', label: 'Fahrenheit (°F)', toBase: (v) => ((v - 32) * 5) / 9, fromBase: (v) => (v * 9) / 5 + 32 },
      { code: 'k', label: 'Kelvin (K)', toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15 },
    ],
  },
  volume: {
    label: 'Volume',
    units: [
      { code: 'l', label: 'Liters', toBase: (v) => v, fromBase: (v) => v },
      { code: 'ml', label: 'Milliliters', toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
      { code: 'gal', label: 'US Gallons', toBase: (v) => v * 3.785411784, fromBase: (v) => v / 3.785411784 },
      { code: 'cup', label: 'US Cups', toBase: (v) => v * 0.2365882365, fromBase: (v) => v / 0.2365882365 },
      { code: 'floz', label: 'Fluid Ounces', toBase: (v) => v * 0.0295735295625, fromBase: (v) => v / 0.0295735295625 },
    ],
  },
  speed: {
    label: 'Speed',
    units: [
      { code: 'kph', label: 'km/h', toBase: (v) => v, fromBase: (v) => v },
      { code: 'mph', label: 'mph', toBase: (v) => v * 1.609344, fromBase: (v) => v / 1.609344 },
      { code: 'ms', label: 'm/s', toBase: (v) => v * 3.6, fromBase: (v) => v / 3.6 },
      { code: 'knot', label: 'Knots', toBase: (v) => v * 1.852, fromBase: (v) => v / 1.852 },
    ],
  },
  data: {
    label: 'Digital Storage',
    units: [
      { code: 'b', label: 'Bytes', toBase: (v) => v, fromBase: (v) => v },
      { code: 'kb', label: 'Kilobytes', toBase: (v) => v * 1024, fromBase: (v) => v / 1024 },
      { code: 'mb', label: 'Megabytes', toBase: (v) => v * 1024 ** 2, fromBase: (v) => v / 1024 ** 2 },
      { code: 'gb', label: 'Gigabytes', toBase: (v) => v * 1024 ** 3, fromBase: (v) => v / 1024 ** 3 },
      { code: 'tb', label: 'Terabytes', toBase: (v) => v * 1024 ** 4, fromBase: (v) => v / 1024 ** 4 },
    ],
  },
};

const UNIT_ALIASES: Record<string, { category: UnitCategory; code: string }> = {
  m: { category: 'length', code: 'm' },
  meter: { category: 'length', code: 'm' },
  meters: { category: 'length', code: 'm' },
  km: { category: 'length', code: 'km' },
  kilometer: { category: 'length', code: 'km' },
  kilometers: { category: 'length', code: 'km' },
  cm: { category: 'length', code: 'cm' },
  centimeter: { category: 'length', code: 'cm' },
  centimeters: { category: 'length', code: 'cm' },
  mm: { category: 'length', code: 'mm' },
  mi: { category: 'length', code: 'mi' },
  mile: { category: 'length', code: 'mi' },
  miles: { category: 'length', code: 'mi' },
  yd: { category: 'length', code: 'yd' },
  yard: { category: 'length', code: 'yd' },
  yards: { category: 'length', code: 'yd' },
  ft: { category: 'length', code: 'ft' },
  foot: { category: 'length', code: 'ft' },
  feet: { category: 'length', code: 'ft' },
  in: { category: 'length', code: 'in' },
  inch: { category: 'length', code: 'in' },
  inches: { category: 'length', code: 'in' },
  kg: { category: 'weight', code: 'kg' },
  kilogram: { category: 'weight', code: 'kg' },
  kilograms: { category: 'weight', code: 'kg' },
  g: { category: 'weight', code: 'g' },
  gram: { category: 'weight', code: 'g' },
  grams: { category: 'weight', code: 'g' },
  mg: { category: 'weight', code: 'mg' },
  lb: { category: 'weight', code: 'lb' },
  lbs: { category: 'weight', code: 'lb' },
  pound: { category: 'weight', code: 'lb' },
  pounds: { category: 'weight', code: 'lb' },
  oz: { category: 'weight', code: 'oz' },
  ounce: { category: 'weight', code: 'oz' },
  ounces: { category: 'weight', code: 'oz' },
  c: { category: 'temperature', code: 'c' },
  celsius: { category: 'temperature', code: 'c' },
  f: { category: 'temperature', code: 'f' },
  fahrenheit: { category: 'temperature', code: 'f' },
  k: { category: 'temperature', code: 'k' },
  kelvin: { category: 'temperature', code: 'k' },
  l: { category: 'volume', code: 'l' },
  liter: { category: 'volume', code: 'l' },
  liters: { category: 'volume', code: 'l' },
  ml: { category: 'volume', code: 'ml' },
  gal: { category: 'volume', code: 'gal' },
  gallon: { category: 'volume', code: 'gal' },
  gallons: { category: 'volume', code: 'gal' },
  cup: { category: 'volume', code: 'cup' },
  cups: { category: 'volume', code: 'cup' },
  mph: { category: 'speed', code: 'mph' },
  kph: { category: 'speed', code: 'kph' },
  kmh: { category: 'speed', code: 'kph' },
  kb: { category: 'data', code: 'kb' },
  mb: { category: 'data', code: 'mb' },
  gb: { category: 'data', code: 'gb' },
  tb: { category: 'data', code: 'tb' },
};

export function convertUnitValue(category: UnitCategory, value: number, fromCode: string, toCode: string): number {
  const units = UNIT_CATEGORIES[category].units;
  const from = units.find((u) => u.code === fromCode) ?? units[0];
  const to = units.find((u) => u.code === toCode) ?? units[1] ?? units[0];
  return to.fromBase(from.toBase(value));
}

// Recursive-descent safe arithmetic evaluator (no eval / new Function)
export function evaluateMathExpression(input: string): number | null {
  const normalized = input
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, `(${Math.PI})`)
    .replace(/\bpi\b/gi, `(${Math.PI})`)
    .replace(/\be\b/g, `(${Math.E})`)
    .replace(/\s+/g, '');

  if (!normalized) return null;

  let pos = 0;

  function peek(): string {
    return normalized[pos] || '';
  }

  function consume(): string {
    return normalized[pos++] || '';
  }

  function parseExpression(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parsePower();
      if (op === '/') {
        if (right === 0) return NaN;
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek() === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === '+') {
      consume();
      return parseUnary();
    }
    if (peek() === '-') {
      consume();
      return -parseUnary();
    }
    return parsePostfix();
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (peek() === '%') {
      consume();
      val /= 100;
    }
    return val;
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      consume();
      const val = parseExpression();
      if (peek() !== ')') return NaN;
      consume();
      return val;
    }

    // Named math functions
    const rest = normalized.slice(pos);
    const fnMatch = rest.match(/^(sqrt|sin|cos|tan|log|ln|abs|floor|ceil|round)\(/i);
    if (fnMatch) {
      const name = fnMatch[1].toLowerCase();
      pos += fnMatch[0].length;
      const arg = parseExpression();
      if (peek() !== ')') return NaN;
      consume();
      switch (name) {
        case 'sqrt':
          return Math.sqrt(arg);
        case 'sin':
          return Math.sin((arg * Math.PI) / 180);
        case 'cos':
          return Math.cos((arg * Math.PI) / 180);
        case 'tan':
          return Math.tan((arg * Math.PI) / 180);
        case 'log':
          return Math.log10(arg);
        case 'ln':
          return Math.log(arg);
        case 'abs':
          return Math.abs(arg);
        case 'floor':
          return Math.floor(arg);
        case 'ceil':
          return Math.ceil(arg);
        case 'round':
          return Math.round(arg);
        default:
          return NaN;
      }
    }

    // Number literal
    const numMatch = rest.match(/^\d*\.?\d+/);
    if (numMatch) {
      pos += numMatch[0].length;
      return parseFloat(numMatch[0]);
    }

    return NaN;
  }

  try {
    const result = parseExpression();
    if (pos !== normalized.length || !Number.isFinite(result)) {
      return null;
    }
    return Math.round(result * 1e10) / 1e10;
  } catch {
    return null;
  }
}

export function detectInstantTool(rawQuery: string): DetectedTool {
  const q = rawQuery.trim();
  if (!q) return null;
  const lower = q.toLowerCase();

  if (/^(calculator|calc|scientific calculator)$/i.test(lower)) {
    return { kind: 'calculator' };
  }

  // Direct arithmetic expression
  if (/^[\d\s.+\-*/^()%×÷−]+$/.test(q) && /[\d]/.test(q) && /[+\-*/^×÷−%]/.test(q)) {
    return { kind: 'calculator', expression: q };
  }
  if (/^(sqrt|sin|cos|tan|log|ln|abs)\s*\(.+\)$/i.test(q)) {
    return { kind: 'calculator', expression: q };
  }

  // Unit conversion
  if (/^(unit converter|converter|convert units)$/i.test(lower)) {
    return { kind: 'converter', category: 'length', value: 1, from: 'mi', to: 'km' };
  }
  const convMatch = lower.match(/^(\d*\.?\d+)\s*([a-z]+)\s+(?:to|in|into)\s+([a-z]+)$/);
  if (convMatch) {
    const val = parseFloat(convMatch[1]);
    const fromAlias = UNIT_ALIASES[convMatch[2]];
    const toAlias = UNIT_ALIASES[convMatch[3]];
    if (fromAlias && toAlias && fromAlias.category === toAlias.category && Number.isFinite(val)) {
      return {
        kind: 'converter',
        category: fromAlias.category,
        value: val,
        from: fromAlias.code,
        to: toAlias.code,
      };
    }
  }

  // Timer / stopwatch
  if (/^(stopwatch|stop watch)$/i.test(lower)) {
    return { kind: 'timer', seconds: 300, mode: 'stopwatch' };
  }
  if (/^(timer|countdown)$/i.test(lower)) {
    return { kind: 'timer', seconds: 300, mode: 'timer' };
  }
  const timerMatch = lower.match(/(?:set (?:a )?)?(\d+)\s*(second|sec|s|minute|min|m|hour|hr|h)\s*timer|timer\s*(?:for)?\s*(\d+)\s*(second|sec|s|minute|min|m|hour|hr|h)/);
  if (timerMatch) {
    const amount = Number(timerMatch[1] || timerMatch[3]);
    const unit = timerMatch[2] || timerMatch[4];
    const mult = /^h/.test(unit) ? 3600 : /^m/.test(unit) ? 60 : 1;
    if (amount > 0 && amount * mult <= 86400) {
      return { kind: 'timer', seconds: amount * mult, mode: 'timer' };
    }
  }

  // Color picker
  if (/^(color picker|colour picker|hex to rgb|rgb to hex|hex color)$/i.test(lower)) {
    return { kind: 'color', hex: '#1A73E8' };
  }
  const hexMatch = q.match(/^#([0-9a-fA-F]{6})$/);
  if (hexMatch) {
    return { kind: 'color', hex: q };
  }

  // Translate
  if (/^(translate|translator)$/i.test(lower)) {
    return { kind: 'translate' };
  }
  const trMatch = q.match(/^translate\s+["']?(.+?)["']?\s+to\s+([a-zA-Z]+)$/i);
  if (trMatch) {
    return { kind: 'translate', text: trMatch[1].trim(), targetLang: trMatch[2].trim() };
  }

  return null;
}

export function formatNumberCompact(num: number): string {
  if (!Number.isFinite(num)) return '0';
  if (Math.abs(num) >= 1e9 || (Math.abs(num) > 0 && Math.abs(num) < 1e-6)) {
    return num.toExponential(4);
  }
  return Number(num.toPrecision(10)).toString();
}

export function safeHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return url;
    }
  } catch {
    // ignore
  }
  return '#';
}
