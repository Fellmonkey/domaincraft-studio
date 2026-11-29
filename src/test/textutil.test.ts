import { describe, it, expect } from 'vitest';
import { splitIdentifier, toDatabaseColumnName } from '@/lib/textutil';

// Cases mirror DomainCraft/pkg/textutil TestToDatabaseColumnName.
describe('toDatabaseColumnName (core parity)', () => {
  it.each([
    ['', ''],
    ['firstName', 'first_name'],
    ['FirstName', 'first_name'],
    ['HTTPPort', 'http_port'],
    ['userID', 'user_id'],
    ['user_id', 'user_id'],
    ['kebab-case', 'kebab_case'],
    ['spaced name', 'spaced_name'],
    ['ALLCAPS', 'allcaps'],
    ['ProductV2', 'product_v2'],
    ['myURLParser', 'my_url_parser'],
    ['IPv4Address', 'i_pv4address'],
    ['__leading', 'leading'],
    ['trailing_', 'trailing'],
    ['double__under', 'double_under'],
  ])('%s -> %s', (input, expected) => {
    expect(toDatabaseColumnName(input)).toBe(expected);
  });
});

describe('splitIdentifier', () => {
  it('splits acronym boundaries', () => {
    expect(splitIdentifier('HTMLParser')).toEqual(['HTML', 'Parser']);
    expect(splitIdentifier('firstName')).toEqual(['first', 'Name']);
  });

  it('keeps simple identifiers whole', () => {
    expect(splitIdentifier('name')).toEqual(['name']);
  });
});
