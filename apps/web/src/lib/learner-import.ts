import {
  learnerImportRowSchema,
  normalizeKenyanPhone,
  type LearnerImportRow,
} from '@somaa/shared';

const value = (row: Record<string, string>, key: string) => row[key]?.trim() ?? '';

export function normalizeLearnerRow(
  row: Record<string, string>,
  rowNumber = 1,
): LearnerImportRow {
  const rawPhone = value(row, 'guardian_phone');
  const guardianPhone = rawPhone ? normalizeKenyanPhone(rawPhone) : '';
  if (rawPhone && !guardianPhone) {
    throw new Error(`Row ${rowNumber}: enter a valid Kenyan guardian phone number.`);
  }

  const rawGender = value(row, 'gender').toLowerCase();
  const gender = rawGender === 'male' ? 'M' : rawGender === 'female' ? 'F' : rawGender.toUpperCase();
  const parsed = learnerImportRowSchema.safeParse({
    admission_number: value(row, 'admission_number'),
    first_name: value(row, 'first_name'),
    last_name: value(row, 'last_name'),
    gender,
    grade_level: value(row, 'grade_level'),
    stream_name: value(row, 'stream_name'),
    boarding_status: value(row, 'boarding_status').toLowerCase(),
    guardian_name: value(row, 'guardian_name'),
    guardian_phone: guardianPhone,
  });

  if (!parsed.success) {
    throw new Error(`Row ${rowNumber}: ${parsed.error.issues[0]?.message ?? 'invalid learner data.'}`);
  }
  return parsed.data;
}

const learnerCsvHeaders = [
  'admission_number',
  'first_name',
  'last_name',
  'gender',
  'grade_level',
  'stream_name',
  'boarding_status',
  'guardian_name',
  'guardian_phone',
];

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let closedQuote = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];

    if (inQuotes) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        inQuotes = false;
        closedQuote = true;
      } else {
        field += character;
      }
      continue;
    }

    if (closedQuote && character !== ',' && character !== '\r' && character !== '\n') {
      if (!/\s/.test(character)) throw new Error('CSV contains characters after a closing quote.');
      continue;
    }

    if (character === '"' && field.length === 0) {
      inQuotes = true;
      continue;
    }
    if (character === '"') throw new Error('CSV contains an unexpected quote.');
    if (character === ',') {
      row.push(field);
      field = '';
      closedQuote = false;
      continue;
    }
    if (character === '\r' || character === '\n') {
      if (character === '\r' && csv[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = '';
      closedQuote = false;
      continue;
    }
    field += character;
  }

  if (inQuotes) throw new Error('CSV contains an unclosed quoted field.');
  if (field || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim())) rows.push(row);
  }
  return rows;
}

export function parseLearnerCsv(csv: string): LearnerImportRow[] {
  const rows = parseCsvRows(csv.replace(/^\uFEFF/, ''));
  const headers = rows.shift()?.map((header) => header.trim().toLowerCase());
  if (!headers || headers.length !== learnerCsvHeaders.length || learnerCsvHeaders.some((header) => !headers.includes(header))) {
    throw new Error(`CSV headers must be: ${learnerCsvHeaders.join(', ')}.`);
  }
  if (rows.length === 0) throw new Error('CSV has no learner rows to import.');
  if (rows.length > 1000) throw new Error('Upload no more than 1000 learners at a time.');

  return rows.map((cells, index) => {
    if (cells.length !== headers.length) {
      throw new Error(`Row ${index + 2}: expected ${headers.length} columns, received ${cells.length}.`);
    }
    const row = Object.fromEntries(headers.map((header, cellIndex) => [header, cells[cellIndex]]));
    return normalizeLearnerRow(row, index + 2);
  });
}
