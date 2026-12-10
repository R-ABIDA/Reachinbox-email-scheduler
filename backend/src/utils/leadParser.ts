import { parse } from 'csv-parse/sync';
import { BadRequestError } from './errors';

export interface ParsedLeadRecord {
  email: string;
  firstName?: string;
  lastName?: string;
  company?: string;
  source: 'CSV' | 'TXT';
}

export interface LeadParseResult {
  totalRecords: number;
  validAddresses: number;
  invalidAddresses: number;
  duplicateAddresses: number;
  uniqueLeads: ParsedLeadRecord[];
  invalidRows: Array<{ line: number; value: string; reason: string }>;
}

const EMAIL_HEADER_ALIASES = new Set([
  'email',
  'e-mail',
  'email_address',
  'email address',
  'emailaddress',
  'mail',
  'recipient',
  'recipient_email',
  'contact_email',
]);

const FIRST_NAME_ALIASES = new Set(['first_name', 'firstname', 'first name', 'fname']);
const LAST_NAME_ALIASES = new Set(['last_name', 'lastname', 'last name', 'lname']);
const COMPANY_ALIASES = new Set(['company', 'organization', 'org', 'company_name']);

const EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function normalizeEmail(raw: string): string {
  return raw.trim().replace(/^["'<]+|[>"']+$/g, '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  if (!email || email.length > 254) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || !domain || domain.length > 253) return false;
  if (local.includes('..') || domain.includes('..')) return false;
  return EMAIL_REGEX.test(email);
}

export function detectLeadFileExtension(filename: string): 'csv' | 'txt' {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.txt')) return 'txt';
  throw new BadRequestError(
    'Unsupported file type. Only .csv and .txt files are allowed.',
    'INVALID_FILE_TYPE'
  );
}

function parseCsvRecords(content: string): LeadParseResult {
  let rows: string[][];
  try {
    rows = parse(content, {
      columns: false,
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      relax_quotes: false,
      trim: true,
    }) as string[][];
  } catch (err) {
    throw new BadRequestError(
      `Malformed CSV file: ${err instanceof Error ? err.message : 'Unable to parse CSV'}`,
      'MALFORMED_CSV'
    );
  }

  if (rows.length === 0) {
    throw new BadRequestError('Uploaded CSV file is empty.', 'EMPTY_FILE');
  }

  const headerCandidates = rows[0].map((col) => col.trim().toLowerCase());
  let emailIdx = headerCandidates.findIndex((h) => EMAIL_HEADER_ALIASES.has(h));
  let firstNameIdx = headerCandidates.findIndex((h) => FIRST_NAME_ALIASES.has(h));
  let lastNameIdx = headerCandidates.findIndex((h) => LAST_NAME_ALIASES.has(h));
  let companyIdx = headerCandidates.findIndex((h) => COMPANY_ALIASES.has(h));

  let startRow = 0;
  if (emailIdx !== -1) {
    startRow = 1;
  } else {
    // Check if first row looks like header words (e.g. "name,contact") without email alias
    const firstRowHasEmail = rows[0].some((cell) => isValidEmail(normalizeEmail(cell)));
    if (!firstRowHasEmail && rows.length > 1) {
      // Find first column that contains valid emails in subsequent rows
      const maxCols = Math.max(...rows.map((r) => r.length));
      for (let c = 0; c < maxCols; c++) {
        if (rows.slice(1, 6).some((r) => r[c] && isValidEmail(normalizeEmail(r[c])))) {
          emailIdx = c;
          break;
        }
      }
      if (emailIdx !== -1) {
        startRow = 1;
      }
    }
    if (emailIdx === -1) {
      emailIdx = 0;
    }
    if (firstNameIdx === -1) firstNameIdx = -1;
    if (lastNameIdx === -1) lastNameIdx = -1;
    if (companyIdx === -1) companyIdx = -1;
  }

  const seen = new Set<string>();
  const uniqueLeads: ParsedLeadRecord[] = [];
  const invalidRows: Array<{ line: number; value: string; reason: string }> = [];

  let totalRecords = 0;
  let validAddresses = 0;
  let invalidAddresses = 0;
  let duplicateAddresses = 0;

  for (let i = startRow; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((cell) => cell.trim() === '')) {
      continue;
    }
    totalRecords += 1;
    const rawEmail = row[emailIdx] ?? '';
    const normalized = normalizeEmail(rawEmail);

    if (!isValidEmail(normalized)) {
      invalidAddresses += 1;
      invalidRows.push({
        line: i + 1,
        value: rawEmail,
        reason: rawEmail.trim() ? 'Invalid email format' : 'Missing email value',
      });
      continue;
    }

    validAddresses += 1;
    if (seen.has(normalized)) {
      duplicateAddresses += 1;
      continue;
    }

    seen.add(normalized);
    uniqueLeads.push({
      email: normalized,
      firstName: firstNameIdx >= 0 ? row[firstNameIdx]?.trim() || undefined : undefined,
      lastName: lastNameIdx >= 0 ? row[lastNameIdx]?.trim() || undefined : undefined,
      company: companyIdx >= 0 ? row[companyIdx]?.trim() || undefined : undefined,
      source: 'CSV',
    });
  }

  return {
    totalRecords,
    validAddresses,
    invalidAddresses,
    duplicateAddresses,
    uniqueLeads,
    invalidRows: invalidRows.slice(0, 50),
  };
}

function parseTxtRecords(content: string): LeadParseResult {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  const seen = new Set<string>();
  const uniqueLeads: ParsedLeadRecord[] = [];
  const invalidRows: Array<{ line: number; value: string; reason: string }> = [];

  let totalRecords = 0;
  let validAddresses = 0;
  let invalidAddresses = 0;
  let duplicateAddresses = 0;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    totalRecords += 1;
    const normalized = normalizeEmail(rawLine);

    if (!isValidEmail(normalized)) {
      invalidAddresses += 1;
      invalidRows.push({
        line: i + 1,
        value: rawLine,
        reason: 'Invalid email format',
      });
      continue;
    }

    validAddresses += 1;
    if (seen.has(normalized)) {
      duplicateAddresses += 1;
      continue;
    }

    seen.add(normalized);
    uniqueLeads.push({
      email: normalized,
      source: 'TXT',
    });
  }

  if (totalRecords === 0) {
    throw new BadRequestError('Uploaded TXT file is empty.', 'EMPTY_FILE');
  }

  return {
    totalRecords,
    validAddresses,
    invalidAddresses,
    duplicateAddresses,
    uniqueLeads,
    invalidRows: invalidRows.slice(0, 50),
  };
}

export function parseLeadBuffer(buffer: Buffer, filename: string): LeadParseResult {
  if (!buffer || buffer.length === 0) {
    throw new BadRequestError('Uploaded file is empty.', 'EMPTY_FILE');
  }

  // Reject binary payloads containing null bytes
  if (buffer.includes(0)) {
    throw new BadRequestError('Invalid text encoding in uploaded file.', 'INVALID_FILE_CONTENT');
  }

  const ext = detectLeadFileExtension(filename);
  const content = buffer.toString('utf8');

  if (ext === 'csv') {
    return parseCsvRecords(content);
  }
  return parseTxtRecords(content);
}

