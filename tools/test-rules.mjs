// Unit checks of the shared registration validator (registration/rules.js). No emulator needed.
// Run: node tools/test-rules.mjs
import assert from 'node:assert/strict';
import { validateRegistration } from '../registration/rules.js';

const member = (i, phone) => ({ name: `Member ${i}`, email: `m${i}@example.com`, phone, institution: 'Test College', year: '3', degree: 'B.Tech', degreeOther: '', department: 'CSE' });
const errorsFor = (track, phones) => validateRegistration({ track, teamName: 'Test Team', teamSize: phones.length, members: phones.map((p, i) => member(i, p)) }).errors;
const phoneErrors = (errors) => Object.fromEntries(Object.entries(errors).filter(([name]) => name.endsWith('-phone')));

let passed = 0;
function check(title, work) { work(); passed++; console.log('  ✓', title); }

check('leader and member sharing a number are both flagged, naming each other', () => {
  const errors = errorsFor('hackathon', ['9000000001', '9000000001', '9000000003']);
  assert.deepEqual(Object.keys(errors).sort(), ['member-0-phone', 'member-1-phone']);
  assert.match(errors['member-0-phone'], /^Member 02 also uses this number\./);
  assert.match(errors['member-1-phone'], /^Member 01 \(team lead\) also uses this number\./);
});

check('two teammates sharing a number are flagged; the leader is not', () => {
  const errors = errorsFor('hackathon', ['9000000001', '9000000002', '9000000003', '9000000003']);
  assert.deepEqual(Object.keys(errors).sort(), ['member-2-phone', 'member-3-phone']);
  assert.match(errors['member-2-phone'], /^Member 04 also uses/);
});

check('all five members sharing one number: each lists the other four', () => {
  const errors = errorsFor('hackathon', Array(5).fill('9000000001'));
  assert.equal(Object.keys(errors).length, 5);
  assert.match(errors['member-4-phone'], /^Member 01 \(team lead\), Member 02, Member 03 and Member 04 also use this number\./);
});

check('numbers are trimmed before comparing', () => {
  const errors = errorsFor('hackathon', ['9000000001', '  9000000001', '9000000001\t']);
  assert.equal(Object.keys(phoneErrors(errors)).length, 3);
});

check('invalid numbers keep their format error and are not compared', () => {
  const errors = errorsFor('hackathon', ['12345', '12345', '+919000000001', '+919000000001', '']);
  assert.match(errors['member-0-phone'], /You entered 5 digits/);
  assert.match(errors['member-1-phone'], /You entered 5 digits/);
  assert.match(errors['member-2-phone'], /digits only/);
  assert.match(errors['member-4-phone'], /Enter a 10-digit/);
  assert.ok(!Object.values(errors).some((text) => /also use/.test(text)));
});

check('a valid number shared with a member whose number is invalid is not a duplicate', () => {
  assert.deepEqual(phoneErrors(errorsFor('hackathon', ['9000000001', '90000000011', '9000000003'])), { 'member-1-phone': 'You entered 11 digits. Enter exactly 10.' });
});

check('correcting the duplicate clears both errors on revalidation', () => {
  assert.equal(Object.keys(errorsFor('hackathon', ['9000000001', '9000000001', '9000000003'])).length, 2);
  assert.deepEqual(errorsFor('hackathon', ['9000000001', '9000000002', '9000000003']), {});
});

check('valid 3-, 4- and 5-member Hackathon teams pass', () => {
  for (const size of [3, 4, 5]) assert.deepEqual(errorsFor('hackathon', Array.from({ length: size }, (_, i) => `900000000${i}`)), {});
});

check('phone numbers are kept as trimmed strings', () => {
  const { value } = validateRegistration({ track: 'hackathon', teamName: 'Test Team', teamSize: 3, members: [member(0, ' 0900000001 '), member(1, '9000000002'), member(2, '9000000003')] });
  assert.equal(value.members[0].phone, '0900000001');
});

check('CTF behaviour is unchanged: members may share a number', () => {
  assert.deepEqual(errorsFor('ctf', ['9000000001', '9000000001', '9000000001']), {});
});

console.log(`\n${passed} checks passed.`);
