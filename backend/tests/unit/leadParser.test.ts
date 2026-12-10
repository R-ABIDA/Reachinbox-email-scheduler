import { describe, expect, it } from 'vitest';
import { parseLeadBuffer } from '../../src/utils/leadParser';

describe('CSV and TXT Lead Parser', () => {
  it('parses CSV with headers, quoted fields, commas inside quotes, normalization, and deduplication', () => {
    const csv = [
      'First Name,Company,Email_Address',
      '"Alice","Acme, Inc.","  ALICE@Example.COM "',
      '"Bob","Beta Corp","bob@beta.io"',
      '"Alice Dup","Acme, Inc.","alice@example.com"',
      '"Bad","Broken","not-an-email"',
    ].join('\n');

    const result = parseLeadBuffer(Buffer.from(csv, 'utf8'), 'leads.csv');

    expect(result.totalRecords).toBe(4);
    expect(result.validAddresses).toBe(3);
    expect(result.invalidAddresses).toBe(1);
    expect(result.duplicateAddresses).toBe(1);
    expect(result.uniqueLeads).toEqual([
      {
        email: 'alice@example.com',
        firstName: 'Alice',
        lastName: undefined,
        company: 'Acme, Inc.',
        source: 'CSV',
      },
      {
        email: 'bob@beta.io',
        firstName: 'Bob',
        lastName: undefined,
        company: 'Beta Corp',
        source: 'CSV',
      },
    ]);
    expect(result.invalidRows).toHaveLength(1);
    expect(result.invalidRows[0].value).toBe('not-an-email');
  });

  it('parses TXT files ignoring blank lines and deduplicating normalized emails', () => {
    const txt = [
      '',
      '  JOHN@Example.com ',
      'jane@domain.co',
      '   ',
      '<john@example.com>',
      'invalid@@email',
    ].join('\n');

    const result = parseLeadBuffer(Buffer.from(txt, 'utf8'), 'contacts.txt');

    expect(result.totalRecords).toBe(4);
    expect(result.validAddresses).toBe(3);
    expect(result.invalidAddresses).toBe(1);
    expect(result.duplicateAddresses).toBe(1);
    expect(result.uniqueLeads.map((l) => l.email)).toEqual([
      'john@example.com',
      'jane@domain.co',
    ]);
  });

  it('rejects unsupported file extensions and binary payloads', () => {
    expect(() => parseLeadBuffer(Buffer.from('a@b.com'), 'malware.exe')).toThrow(
      /Unsupported file type/i
    );
    expect(() => parseLeadBuffer(Buffer.from([0x41, 0x00, 0x42]), 'leads.csv')).toThrow(
      /Invalid text encoding/i
    );
  });
});

